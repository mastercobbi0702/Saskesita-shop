# Parte 3 · Lo que ve la clienta Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La clienta (con cuenta o invitada) escribe y lee mensajes con la tienda desde «Mi pedido» y desde «Mi cuenta → Mensajes», con hasta 3 fotos por mensaje, reducidas en el navegador y revisadas en el servidor. Con la tienda encendida y el chat leído, «Mi pedido» deja de mandarla a WhatsApp (13.1, 13.2, filas 1, 4, 6 y 8 de 13.3, y 17.7). Con la tienda apagada, todo queda como hoy.

**Architecture:**
- Las seis funciones de la clienta de la 0053 (P1) se llaman solo desde `src/lib/datos/acciones-chat.ts` (`"use server"`), `src/lib/chat/leer.ts` (`server-only`) y las dos rutas de foto, con el service role y el acceso de la cookie `sk_token` o la sesión (G24, G25).
- Del lado del navegador, `src/lib/chat/canal.ts` envuelve las acciones y `src/lib/chat/vista.ts` convierte lo que regresa la base en `PaginaVista`. `Conversacion` (cliente) guarda su propio estado, lee cada 10 s con la pestaña visible y nunca recarga (G23). Se escribe completa aquí, con lo que el panel usa (D18).
- Las fotos se reducen siempre en el navegador (`reducir(archivo, { siempre: true })`, JPEG 0.85 de 2000 px o menos, sin metadatos), se suben con una URL firmada y se revisan en el servidor (`revisarFotoSubida`) antes de registrarse.
- «Mi pedido» recibe `chat` y `borrador` del servidor y arma `ctx.chat`. Con `ctx.chat`, cada «escríbenos por WhatsApp» pasa a «escríbenos un mensaje»; sin él, el texto de hoy, literal.

**Tech Stack:** Next.js 16 (App Router, server actions, route handlers), React 19, TypeScript, Supabase (Postgres 0053 de P1, Storage depósito `mensajes`), Vitest (proyectos `unit`, `contract`, `integracion`), Playwright (`playwright.fase7a.config.ts`, proyectos `encendido`, `encendido-movil` y `dinero`), `@axe-core/playwright`.

**Spec:** `/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/docs/superpowers/specs/2026-12-24-chat-tienda-design.md`. Secciones: 4.1 a 4.4, 7.4 (lo de la clienta), 7.5 (lo de la clienta), 8, 10 (`limitePorIp`), 13.1, 13.2, 13.3 (filas 1, 4, 6 y 8), 15.1 (las pruebas de esta parte), 15.2-1, 15.2-2, 15.2-4, 17.7 y 18 (aviso simplificado).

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

Las de esta parte:

- **P3-1 · Dos versiones de «Mi pedido».** Todo cambio de WhatsApp a mensaje en `LoQueSigue.tsx` y `CancelarCompra.tsx` depende de `ctx.chat` (o de la prop `chat`). Con `ctx.chat` nulo (tienda apagada, o la lectura del chat falló), el texto y el enlace de hoy, literal. El único «WhatsApp» que queda con `ctx.chat` es el de contra entrega (`LoQueSigue.tsx:330-331`, «Te escribimos por WhatsApp para acordar la entrega.»; T&C 5.3).
- **P3-2 · Lo de P1 no se toca.** `src/lib/chat/tipos.ts`, la parte de P1 de `reglas.ts`, `tests/helpers/chat.ts` y la 0053 son de P1. Esta parte solo agrega al final de `reglas.ts` y de `chat-reglas.test.ts`.
- **P3-3 · Pruebas de componentes sin navegador.** Los proyectos `unit` y `contract` corren en `node`, sin jsdom, con archivos `.test.ts`: los componentes se pintan con `createElement` y `renderToStaticMarkup` de `react-dom/server`, como `tests/unit/lo-que-sigue-acciones.test.ts`. Lo que necesita navegador (subir, leer cada 10 s, el visor) se prueba en las E2E.
- **P3-4 · Lo de cliente no importa nada de servidor.** `canal.ts`, `vista.ts`, `reglas.ts`, `reducir-foto.ts` y los componentes de `src/components/chat/` (menos `SeccionMensajesPedido.tsx`, que es de servidor y no lleva `"use client"`) no importan `server-only`, `@/lib/acceso/cookie` ni `@/lib/supabase/admin` (D31). El cliente de Supabase del navegador se importa dinámico dentro de la subida.
- **P3-5 · Las E2E de esta parte no leen correo.** `encenderTienda()` deja `avisos.pausado: true`; los correos del chat son de P5·T7. Lo que en el diseño pasa por correo (15.2-2, el código para recuperar el enlace) aquí se hace con `tokenDe` (Notas para quien ejecuta).
- **P3-6 · Lo de P5 no se toca.** Las filas 2, 3, 5, 7 y 9 de 13.3 (`pago.ts:218`, `:227`, `:292`, `:360`), `botonChat` en las cinco ramas y el comentario de `pago.ts:289` son de P5·T3; `botonChat` y `con_cuenta` en `componer.ts` son de P5·T1 (contrato, sección 2, P5). En `plantillas-pago.test.ts` esta parte cambia solo las líneas de las filas 1 y 4 (`:107`, `:141`, `:210`, `:223`, `:235`, `:244`, `:255`, `:332`): la fila 6 (`pago.ts:330`) no tiene aserción en ese archivo, la fija `plantillas-avisos.test.ts:470`. En `plantillas-avisos.test.ts` solo cambian `:470` (fila 6) y `:742` (fila 8).
- **P3-7 · El selector de fotos.** `accept="image/jpeg,image/png,image/webp"`, `multiple` y sin `capture` (diseño 8): el celular ofrece la galería y la cámara.
- **P3-8 · El borrador nunca es texto de la URL.** `?escribir=` solo acepta las claves de `BORRADORES`; cualquier otra cosa se ignora.
- **P3-9 · Sin `<a>` en el texto de un mensaje.** El texto se pinta como texto de React (`whitespace-pre-wrap`), sin `dangerouslySetInnerHTML` ni detección de direcciones (diseño 4.2).

## Mapa de archivos

Todas las rutas son relativas a la raíz del worktree. Nada de esta parte está fuera de git.

| Archivo | Tarea | Qué |
|---|---|---|
| `saskesita/src/lib/chat/reglas.ts` | 1 | Modificar: `puedeEnviar`, `BORRADORES`, `ClaveBorrador`, `esClaveBorrador`, `textoBorrador` y `hrefConBorrador` al final. |
| `saskesita/tests/unit/chat-reglas.test.ts` | 1 | Modificar: un `describe` al final. |
| `saskesita/src/lib/archivos/reducir-foto.ts` | 2 | Crear: `LADO_MAXIMO` y `reducir` con sus dos firmas. |
| `saskesita/src/components/pedido/SubirComprobante.tsx` | 2 | Modificar: quita su `LADO_MAXIMO` y su `reducir`, y los importa de `reducir-foto.ts`. |
| `saskesita/src/lib/archivos/firma-archivo.ts` | 2 | Modificar: `MimeFotoChat` y `esMimeFotoChat` al final. |
| `saskesita/src/lib/chat/fotos-servidor.ts` | 2 | Crear: `FotoRevisada` y `revisarFotoSubida`. |
| `saskesita/tests/unit/reducir-foto.test.ts` | 2 | Crear. |
| `saskesita/tests/integracion/chat-fotos.test.ts` | 2 | Crear. |
| `saskesita/src/lib/datos/acciones-chat.ts` | 3 | Crear: las cinco acciones de la clienta. |
| `saskesita/src/lib/chat/leer.ts` | 3 | Crear: `leerChatClienta`. |
| `saskesita/tests/contract/acciones-chat.test.ts` | 3 | Crear. |
| `saskesita/src/app/(tienda)/pedido/[numero]/mensajes/foto/[id]/route.ts` | 4 | Crear. |
| `saskesita/src/app/(tienda)/cuenta/mensajes/foto/[id]/route.ts` | 4 | Crear. |
| `saskesita/tests/contract/chat-foto-ruta.test.ts` | 4 | Crear: un `describe` por ruta. |
| `saskesita/tests/unit/rpc-revocadas.test.ts` | 4 | Modificar: una prueba al final del `describe`. |
| `saskesita/src/lib/chat/vista.ts` | 5 | Crear: `MensajeVista`, `PaginaVista` y `vistaDeClienta`. |
| `saskesita/src/lib/chat/canal.ts` | 5 | Crear: `ClaveCanal`, `RespuestaCanal`, `CanalChat`, `canalClienta` y `canalDe`. |
| `saskesita/src/components/chat/Burbuja.tsx` | 5 | Crear. |
| `saskesita/src/components/chat/VisorFoto.tsx` | 5 | Crear. |
| `saskesita/src/components/chat/CajaMensaje.tsx` | 5 | Crear. |
| `saskesita/src/components/chat/Conversacion.tsx` | 5 | Crear, completa (D18). |
| `saskesita/src/components/legal/AvisoSimplificado.tsx` | 5 | Modificar: el contexto `mensajes`. |
| `saskesita/tests/unit/componentes-legales.test.ts` | 5 | Modificar: el contexto `mensajes`. |
| `saskesita/tests/unit/chat-vista.test.ts` | 5 | Crear. |
| `saskesita/tests/unit/chat-burbuja.test.ts` | 5 | Crear. |
| `saskesita/src/components/chat/SeccionMensajesPedido.tsx` | 6 | Crear: `SeccionMensajesPedido` y `AvisoMensajesPedido`. |
| `saskesita/src/components/pedido/LoQueSigue.tsx` | 6 y 8 | Modificar: T6 solo `ContextoMiPedido.chat?`; T8 los textos y enlaces de 13.2 y la prop `chat` de `CancelarCompra`. |
| `saskesita/src/components/pedido/VistaMiPedido.tsx` | 6 | Modificar: props `chat` y `borrador`, `ctx.chat`, el aviso y la sección. |
| `saskesita/src/app/(tienda)/pedido/[numero]/page.tsx` | 6 | Modificar: `searchParams`, `leerChatClienta` y el borrador. |
| `saskesita/tests/unit/mi-pedido-chat.test.ts` | 6 | Crear: `ctx.chat`, el aviso y la sección sobre lo que pinta `VistaMiPedido`. |
| `saskesita/tests/helpers/chat-e2e.ts` | 6 | Crear: los ayudantes de P3·T6 de 5.12. |
| `saskesita/tests/chat-invitada.encendido.spec.ts` | 6 | Crear: E2E 15.2-2. |
| `saskesita/src/app/(tienda)/cuenta/mensajes/page.tsx` | 7 | Crear. |
| `saskesita/src/app/(tienda)/cuenta/_componentes/nav-lateral.tsx` | 7 | Modificar: `conMensajes`. |
| `saskesita/src/app/(tienda)/cuenta/layout.tsx` | 7 | Modificar: le pasa `conMensajes`. |
| `saskesita/tests/unit/cuenta-mensajes.test.ts` | 7 | Crear: `NavLateral` con y sin «Mensajes», y la página con la tienda apagada y encendida. |
| `saskesita/tests/chat-clienta.encendido.spec.ts` | 7 | Crear: E2E 15.2-1. |
| `saskesita/src/components/pedido/CancelarCompra.tsx` | 8 | Modificar: prop `chat` y los textos de 17.7. |
| `saskesita/src/lib/avisos/plantillas/pago.ts` | 8 | Modificar: filas 1, 4 y 6 de 13.3. |
| `saskesita/src/lib/legales/textos-checkout.ts` | 8 | Modificar: `REGRESO_SIN_COSTO`. |
| `saskesita/src/lib/errores/codigos.ts` | 8 | Modificar: los cuatro textos de 5.7. |
| `saskesita/tests/unit/whatsapp-mi-pedido.test.ts` | 8 | Crear. |
| `saskesita/tests/unit/lo-que-sigue-pago.test.ts` | 8 | Modificar. |
| `saskesita/tests/unit/lo-que-sigue-acciones.test.ts` | 8 | Modificar. |
| `saskesita/tests/unit/plantillas-pago.test.ts` | 8 | Modificar: filas 1 y 4. |
| `saskesita/tests/unit/plantillas-avisos.test.ts` | 8 | Modificar: `:470` y `:742`. |
| `saskesita/tests/postventa-correos.encendido.spec.ts` | 8 | Modificar: `:525` y `:535`. |
| `saskesita/tests/procesos-automaticos.encendido.spec.ts` | 8 | Modificar: `:226`. |
| `saskesita/tests/compra-topes.dinero.spec.ts` | 8 | Modificar: `:94`, `:117`, `:124-129`, `:144` y `:197`. |
| `saskesita/tests/helpers/imagenes.ts` | 9 | Modificar: `imagenDeRuido`, `conExifGps` y `tieneExif`. |
| `saskesita/tests/subida-celular.encendido-movil.spec.ts` | 9 | Modificar: importa `imagenDeRuido`. |
| `saskesita/tests/unit/imagenes-exif.test.ts` | 9 | Crear: `conExifGps` y `tieneExif`. |
| `saskesita/tests/chat-movil.encendido-movil.spec.ts` | 9 | Crear: E2E 15.2-4. |

## Interfaces que comparte todo el plan

Copia exacta de las secciones del contrato que esta parte usa o produce.

### 5.2 Las funciones de la 0053: firma, atributos, permisos y dueña

Todas llevan `set search_path = ''`. «definer» quiere decir `security definer`. Permisos (G5): primero `revoke all on function <firma> from public, anon, authenticated, service_role;` y después el `grant execute` de la columna. «Nadie» quiere decir sin `grant`.

| # | Firma (como la lee `to_regprocedure`) | Regresa | Atributos | `grant execute` a | Tarea |
|---|---|---|---|---|---|
| 8 | `public.mensajes_clienta(text,text,uuid,bigint,bigint)` | `jsonb` | definer, stable, plpgsql | `service_role` | P1·T3 |
| 9 | `public.enviar_mensaje_clienta(text,text,uuid,text,text,uuid[],bigint)` | `jsonb` | definer, volatile, plpgsql | `service_role` | P1·T3 |
| 10 | `public.autorizar_foto_clienta(text,text,uuid,text,integer)` | `jsonb` | definer, volatile, plpgsql | `service_role` | P1·T3 |
| 11 | `public.registrar_foto_clienta(text,text,uuid,text,text)` | `jsonb` | definer, volatile, plpgsql | `service_role` | P1·T3 |
| 12 | `public.marcar_leida_clienta(text,text,uuid,bigint)` | `jsonb` | definer, volatile, plpgsql | `service_role` | P1·T3 |
| 13 | `public.foto_clienta(text,text,uuid,uuid)` | `jsonb` | definer, stable, plpgsql | `service_role` | P1·T3 |

(Del contrato 5.2: solo los renglones 8 a 13, las seis de la clienta.)

**Nombres de los argumentos y valores por omisión**, los del diseño 7.1 y 7.2:
- 2 `p_texto`; 3 `p_cliente_id, p_pedido_id`; 4 `p_numero, p_token, p_auth_uid, p_crear`; 5 `p_conversacion_id`; 6 `p_conversacion_id, p_autor, p_leido_hasta`; 7 `p_conversacion_id, p_autor, p_personal_id, p_acceso_id, p_pedido_id, p_texto, p_fotos, p_visto_hasta`.
- 8 `p_numero, p_token, p_auth_uid, p_desde_id bigint default null, p_antes_id bigint default null`; 9 `p_numero, p_token, p_auth_uid, p_pedido_numero, p_texto, p_fotos, p_visto_hasta`; 10 `p_numero, p_token, p_auth_uid, p_mime, p_tamano`; 11 `p_numero, p_token, p_auth_uid, p_ruta, p_sha256`; 12 `p_numero, p_token, p_auth_uid, p_hasta_id`; 13 `p_numero, p_token, p_auth_uid, p_foto_id`.
- 14 `p_filtro text default 'todas', p_q text default null, p_pagina integer default 1` (por eso la firma de la fila 14 es `(text,text,integer)`, corregida el 2026-12-29); 15 `p_id, p_desde_id bigint default null, p_antes_id bigint default null`; 16 `p_conversacion_id, p_pedido_id, p_texto, p_fotos, p_visto_hasta`; 17 `p_cliente_id, p_pedido_id`; 18 `p_conversacion_id, p_hasta_id`; 19 `p_conversacion_id`; 20 `p_conversacion_id, p_mime, p_tamano`; 21 `p_conversacion_id, p_ruta, p_sha256`; 22 `p_pedido_id, p_limite integer default 5`; 23 `p_tope integer default 1000`.

### 5.3 Qué hace cada función y qué regresa

Convenciones de esta sección:
- Las llaves de `jsonb` van tal cual, en `snake_case`. Los `uuid` van como texto, los `bigint` y `integer` como número y los `timestamptz` como los arma `to_jsonb` o `jsonb_build_object`.
- «Ronda» y «leído» son las del diseño 6.2. La marca de lo leído siempre se calcula así: `<lado>_leyo_hasta = greatest(<lado>_leyo_hasta, least(coalesce(X, 0), coalesce(<id máximo de la conversación>, 0)))`, y después `<lado>_sin_leer_desde = public._chat_sin_leer_desde(id, <autor del otro lado>, <lado>_leyo_hasta nuevo)`.
- Toda función que cambia una conversación la bloquea primero con `select … for update`, en una sentencia aparte (diseño 6.2, «Candados»).

**Reglas comunes de las seis de la clienta (8 a 13)**, en este orden:
1. `perform public._solo_servidor();`
2. Con la tienda apagada, `if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then return jsonb_build_object('ok', false, 'error', 'CHAT_NO_DISPONIBLE'); end if;`
3. Revisa sus argumentos (dice cuáles cada una), salvo `registrar_foto_clienta` (n.º 11), que revisa primero el acceso y después `p_sha256`.
4. Resuelve el acceso con `public._chat_conversacion_clienta(p_numero, p_token, p_auth_uid, <p_crear>)`: si regresa `ok` falso, lo regresa tal cual.
5. Los errores **se regresan** (`jsonb_build_object('ok', false, 'error', 'CODIGO')`); nunca `raise`, para que el contador de `consumir_rate_limit` quede guardado.

**4 · `_chat_conversacion_clienta`** → `{"ok": true, "conversacion_id": uuid|null, "cliente_id": uuid|null, "pedido_id": uuid|null, "acceso_id": uuid|null}`, o `{"ok": false, "error": "SIN_ACCESO"|"CHAT_EN_TU_CUENTA"}`.
- `p_numero` nulo: sin `p_auth_uid`, o sin fila en `clientes` con `auth_user_id = p_auth_uid`, da `SIN_ACCESO`. Si no, `cliente_id` es esa fila y `pedido_id` y `acceso_id` van nulos.
- `p_numero` con valor: `select a.pedido_id, a.acceso_id from public._acceso_pedido(p_numero, p_token, p_auth_uid) a`. Sin fila, `SIN_ACCESO`. Si el pedido tiene `cliente_id`, `CHAT_EN_TU_CUENTA`. Si no, `pedido_id` y `acceso_id` son los de esa fila y `cliente_id` va nulo.
- `conversacion_id`: la que ya existe con ese `cliente_id` o `pedido_id`. Si no hay y `p_crear` es verdadero, la crea con `_chat_crear_conversacion`; si no, va nulo.

**3 · `_chat_crear_conversacion(p_cliente_id, p_pedido_id)`** → el `id`.
- Con `p_cliente_id`: `insert into public.conversaciones (cliente_id) values (p_cliente_id) on conflict (cliente_id) do nothing returning id into v_id;` y, si `v_id` es nulo, `select c.id into v_id from public.conversaciones c where c.cliente_id = p_cliente_id;`.
- Con `p_pedido_id`: lo mismo con `pedido_id`.
- Si no recibe exactamente uno de los dos (llegan los dos o ninguno), lanza `CHAT_NO_EXISTE` (`raise exception`).
- Es la única que inserta en `conversaciones`.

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

**8 · `mensajes_clienta`** → `{"ok": true, "conversacion": null | {"id", "estado", "sin_leer": integer, "fotos_usadas": integer, "clienta_escribio": boolean}, "mensajes": [{"id", "autor", "firma": "Saskesita"|null, "texto", "creado_en", "pedido_numero": text|null, "fotos": [uuid]}], "hay_anteriores": boolean}`.
- `p_crear` falso: sin conversación, `{"ok": true, "conversacion": null, "mensajes": [], "hay_anteriores": false}`.
- `sin_leer`: los mensajes de la tienda con `id > clienta_leyo_hasta`. `fotos_usadas`: `_chat_fotos_vivas(id)`. `clienta_escribio`: si existe un mensaje suyo en la conversación (opción 1).
- `firma`: `'Saskesita'` en los de la tienda y nulo en los suyos. Nunca regresa `personal_id` ni el nombre del personal.
- `pedido_numero`: el `numero` del pedido marcado. `fotos`: los `id` de sus fotos, ordenados por `subida_en, id`.
- Páginas de 50, siempre en orden ascendente de `id`:
  - con `p_desde_id`, los de `id > p_desde_id` (los 50 primeros), y `hay_anteriores` falso;
  - si no, con `p_antes_id`, los 50 más nuevos con `id < p_antes_id`;
  - sin los dos, los 50 más nuevos.
  - En los dos últimos casos, `hay_anteriores` dice si hay alguno más viejo que el primero regresado. Si llegan los dos, gana `p_desde_id`.

**9 · `enviar_mensaje_clienta`** → `{"ok": true, "mensaje_id": bigint}`.
- Acceso con `p_crear = coalesce(cardinality(p_fotos), 0) = 0`. Si la conversación sigue nula (traía fotos), `CHAT_FOTO_VENCIDA`.
- Pedido marcado (`p_pedido_numero`, comparado tal cual con `pedidos.numero`; nulo o `''` es «ninguno»):
  - cuenta: debe tener `cliente_id` = el de la conversación y `eliminado_en is null`;
  - invitada: solo el suyo (`pedidos.id` = el `pedido_id` de la conversación).
  - Si no, `CHAT_PEDIDO_AJENO`.
- Registra con `_chat_registrar_mensaje(<conversación>, 'clienta', null, <acceso_id>, <pedido marcado>, p_texto, p_fotos, p_visto_hasta)` y regresa lo que ella regrese.
- No revisa el estado del pedido: una invitada escribe también en un pedido cancelado.
- Si el primer mensaje no pasa las reglas del texto (`CHAT_MENSAJE_VACIO` o `CHAT_TEXTO_LARGO`), la conversación que creó el acceso se queda creada y sin mensajes. No es un fallo: hay una sola por pedido o por cuenta, la bandeja la esconde (`ultimo_mensaje_en is not null`), el siguiente mensaje la reutiliza y `abrir_conversacion_panel` (n.º 17) ya crea conversaciones vacías a propósito. Las invariantes C1 a C6 (P2·T3) y la purga de `mantenimiento_diario` no suponen que toda conversación tenga mensajes: C3 tolera `ultimo_mensaje_en` y `ultimo_autor` nulos con 0 mensajes (con `is distinct from`, nulo contra nulo no es violación).

**10 · `autorizar_foto_clienta`** → `{"ok": true, "ruta": text}`. En este orden:
1. `p_mime` en `image/jpeg`, `image/png` o `image/webp`, y `p_tamano` entre 1 y 5242880; si no, `CHAT_FOTO_INVALIDA`.
2. Acceso con `p_crear` verdadero.
3. Bloquea la conversación; si ya no existe, `CHAT_NO_EXISTE`.
4. `_chat_fotos_vivas(id) >= 50` da `CHAT_FOTOS_TOPE`.
5. Cuota en MB: la suma de `tamano_bytes` de las fotos con `subida_por = 'clienta'` y `subida_en >= (date_trunc('day', now() at time zone 'America/Mexico_City') at time zone 'America/Mexico_City')`, más 5242880, si pasa de 157286400, da `CHAT_CUOTA_DIARIA`.
6. Cuota en fotos: `if not public.consumir_rate_limit('chat_fotos:global', 200, 86400)` da `CHAT_CUOTA_DIARIA`.
7. Inserta la foto autorizada: `ruta = <conversacion_id> || '/' || gen_random_uuid() || '.' || <jpg|png|webp>`, `mime = p_mime`, `tamano_bytes = 5242880`, `subida_por = 'clienta'`, `sha256` nulo. Regresa la ruta.

**11 · `registrar_foto_clienta`** → `{"ok": true, "foto_id": uuid}`. En este orden:
1. Acceso con `p_crear` falso; sin conversación, `CHAT_FOTO_VENCIDA`.
2. `p_sha256 !~ '^[0-9a-f]{64}$'` da `CHAT_FOTO_INVALIDA`.
3. Bloquea (`for update`) la foto con `ruta = p_ruta`, de esa conversación, `subida_por = 'clienta'`, `sha256 is null`, `mensaje_id is null` y `subida_en >= now() - interval '24 hours'`. Si no hay, `CHAT_FOTO_VENCIDA`.
4. El objeto: `select o.metadata->>'mimetype', (o.metadata->>'size')::bigint from storage.objects o where o.bucket_id = 'mensajes' and o.name = p_ruta`, como `registrar_comprobante` (`0036:4151-4158`). Si no está, si el tipo no es el de la foto o si el tamaño no está entre 1 y 5242880, `CHAT_FOTO_INVALIDA`.
5. `update … set sha256 = p_sha256, tamano_bytes = <tamaño real>`. Regresa su `id`.

**12 · `marcar_leida_clienta`** → `{"ok": true}`. Acceso con `p_crear` falso; sin conversación, `{"ok": true}` sin hacer nada. Si no, bloquea y aplica la marca de la clienta con `p_hasta_id`.

**13 · `foto_clienta`** → `{"ok": true, "ruta": text}`. Acceso con `p_crear` falso. La foto debe ser de su conversación y estar mandada (`mensaje_id` no nulo) o ser suya, pendiente y confirmada (`subida_por = 'clienta'` y `sha256` no nulo). Si no, `SIN_ACCESO`.


### 5.7 Códigos de error

**Los 15 nuevos**, con su texto literal (diseño 7.6). Cada uno lo agrega la tarea que lo lanza por primera vez (G17):

| Código | Texto | Tarea |
|---|---|---|
| `MENSAJE_INMUTABLE` | `"Los mensajes no se pueden cambiar."` | P1·T1 |
| `CHAT_ESPERA` | `"Espera unos minutos antes de mandar otro mensaje."` | P1·T2 |
| `CHAT_MENSAJE_VACIO` | `"Escribe un mensaje o agrega una foto."` | P1·T2 |
| `CHAT_TEXTO_LARGO` | `"Tu mensaje pasa de 2,000 caracteres. Acórtalo o mándalo en dos partes."` | P1·T2 |
| `CHAT_FOTOS_MAXIMO` | `"Puedes mandar hasta 3 fotos por mensaje."` | P1·T2 |
| `CHAT_FOTO_VENCIDA` | `"No pudimos adjuntar tus fotos. Quítalas y vuelve a agregarlas."` | P1·T2 |
| `CHAT_NO_EXISTE` | `"Esa conversación ya no existe. Recarga la página."` | P1·T2 |
| `CHAT_EN_TU_CUENTA` | `"Este pedido es de una cuenta: escríbenos desde Mi cuenta → Mensajes."` | P1·T2 |
| `CHAT_FOTOS_TOPE` | `"Esta conversación ya tiene 50 fotos, el máximo. Puedes seguir escribiendo."` | P1·T3 |
| `CHAT_FOTO_INVALIDA` | `"Esa foto no se pudo leer. Prueba con otra o con una captura de pantalla."` | P1·T3 |
| `CHAT_CUOTA_DIARIA` | `"Por ahora no podemos recibir más fotos. Manda tu mensaje sin foto o inténtalo más tarde."` | P1·T3 |
| `CHAT_PEDIDO_AJENO` | `"Ese pedido no es de esta cuenta."` | P1·T3 |
| `CHAT_NO_DISPONIBLE` | `"Los mensajes todavía no están disponibles. Escríbenos por WhatsApp."` | P1·T3 |
| `CONSTANCIA_CHAT_INVALIDA` | `"Elige un mensaje que la clienta haya escrito sobre este pedido, después de comprarlo."` | P6·T2 |
| `REEMBOLSO_POR_MENSAJE` | `"Con un mensaje de la tienda web no se registra su cuenta: elige «Ofrecerle elegir» y ella pone su CLABE en «Mi pedido», con un código a su correo."` | P6·T2 |

Se reutilizan, sin cambiarlos: `SIN_ACCESO`, `ROL_INSUFICIENTE`, `DEMASIADOS_INTENTOS` y `PEDIDO_INEXISTENTE`. Para un error que no es de negocio, las acciones usan `codigo: "ERROR_DESCONOCIDO"` con el texto genérico (`mensajeDeError(null)`), como `fallo("ERROR_DESCONOCIDO")` del panel.

**Dónde van:**
- `src/lib/errores/codigos.ts`: al final de `MENSAJES`, inmediatamente antes de la línea `} as const satisfies Record<string, string>;`.
  - P1·T1 escribe primero la línea de comentario `  // Chat (0053): diseño 7.6.` y debajo su código. P1·T2 y P1·T3 agregan los suyos debajo de los anteriores, siempre antes de esa línea de cierre.
  - P6·T2 escribe `  // Constancia por mensaje (0054): diseño 7.6 y 17.` y sus dos códigos.
  - Formato de las entradas de alrededor: una línea; si pasa de 110 columnas, la clave en una línea y el texto en la siguiente, con cuatro espacios.
- `tests/unit/errores-codigos.test.ts`: cada tarea agrega sus códigos en un renglón nuevo, `  "CODIGO", "CODIGO",`, inmediatamente antes de la línea `];` que cierra `DEL_CONTRATO` (la primera `];` después de `const DEL_CONTRATO = [`).

**Los cuatro textos que cambian** (P3·T8, diseño 13.2). Se cambia la línea del texto, literal:

| Código | Línea de hoy | Línea nueva |
|---|---|---|
| `LIMITE_COMPROBANTES` | `    "Ya no puedes subir más comprobantes desde el sitio. Escríbenos por WhatsApp.",` | `    "Ya no puedes subir más comprobantes desde el sitio. Escríbenos y lo resolvemos contigo.",` |
| `CUOTA_DIARIA` | `    "Por ahora no podemos recibir archivos; envíanos tu comprobante por WhatsApp.",` | `    "Por ahora no podemos recibir archivos. Escríbenos y lo resolvemos contigo.",` |
| `SOLO_PREVENTA_CANCELABLE` | `    "En línea puedes cancelar todo el pedido o solo la preventa. Para otras piezas, escríbenos por WhatsApp.",` | `    "En línea puedes cancelar todo el pedido o solo la preventa. Para otras piezas, escríbenos.",` |
| `FUERA_DE_PLAZO` | `  FUERA_DE_PLAZO: "El plazo para hacer esto ya terminó. Escríbenos por WhatsApp.",` | `  FUERA_DE_PLAZO: "El plazo para hacer esto ya terminó. Escríbenos y lo revisamos.",` |


### 5.8 Tipos de la base y módulos de TypeScript (lo de la clienta)

**`src/lib/chat/tipos.ts`.** Lo crea P1·T2 completo, menos `MensajeConstancia`, que P6·T6 agrega al final. Son las formas de 5.3, tal cual llegan de la base (llaves en `snake_case`):
```ts
export type AutorChat = "clienta" | "tienda";
export type EstadoConversacion = "abierta" | "resuelta";
export type FiltroBandeja = "todas" | "sin_contestar" | "resueltas";

/** Resultado de las acciones de la clienta: el código va aparte para que la vista decida qué pintar. */
export type ResultadoChat<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; codigo: string; error: string };

/** mensajes_clienta (5.3, 8). */
export interface MensajeClienta {
  id: number;
  autor: AutorChat;
  firma: "Saskesita" | null;
  texto: string;
  creado_en: string;
  pedido_numero: string | null;
  fotos: string[];
}
export interface ConversacionClienta {
  id: string;
  estado: EstadoConversacion;
  sin_leer: number;
  fotos_usadas: number;
  clienta_escribio: boolean;
}
export interface PaginaClienta {
  conversacion: ConversacionClienta | null;
  mensajes: MensajeClienta[];
  hay_anteriores: boolean;
}
/** Lo que lee «Mi pedido»: la página, o que el pedido es de una cuenta (CHAT_EN_TU_CUENTA). */
export type ChatDeMiPedido = PaginaClienta | { enCuenta: true };

/** bandeja_mensajes_panel (5.3, 14). */
export interface FilaBandeja {
  id: string;
  nombre: string | null;
  invitada: boolean;
  pedido_numero: string | null;
  extracto: string;
  fotos: number;
  ultimo_autor: AutorChat;
  ultimo_mensaje_en: string;
  esperando_desde: string | null;
  sin_leer: boolean;
  estado: EstadoConversacion;
}
export interface Bandeja {
  total: number;
  filas: FilaBandeja[];
}

/** conversacion_panel (5.3, 15). */
export interface MensajePanel {
  id: number;
  autor: AutorChat;
  personal_nombre: string | null;
  texto: string;
  creado_en: string;
  pedido_id: string | null;
  pedido_numero: string | null;
  fotos: string[];
}
export interface PedidoDeConversacion {
  id: string;
  numero: string;
  estado: string;
  creado_en: string;
}
export interface ConversacionPanel {
  conversacion: {
    id: string;
    estado: EstadoConversacion;
    resuelta_en: string | null;
    resuelta_por_nombre: string | null;
    creada_en: string;
    ultimo_mensaje_en: string | null;
    ultimo_autor: AutorChat | null;
    esperando_desde: string | null;
    sin_leer: boolean;
    tienda_leyo_hasta: number;
    fotos_usadas: number;
  };
  clienta: {
    nombre: string | null;
    email: string | null;
    telefono: string | null;
    cliente_id: string | null;
    invitada: boolean;
  };
  pedidos: PedidoDeConversacion[];
  mensajes: MensajePanel[];
  hay_anteriores: boolean;
}

/** mensajes_de_pedido_panel (5.3, 22). */
export interface MensajeDePedido {
  id: number;
  autor: AutorChat;
  personal_nombre: string | null;
  texto: string;
  creado_en: string;
  fotos: number;
}
export interface MensajesDePedido {
  conversacion_id: string | null;
  mensajes: MensajeDePedido[];
}
```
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
- P1·T2 lo crea con:
  ```ts
  export const MAX_TEXTO = 2000;
  export const MAX_FOTOS_MENSAJE = 3;
  export const MAX_FOTOS_CONVERSACION = 50;
  export const INTERVALO_MS = 10_000;
  /** La forma de la ruta de una foto: la misma del CHECK de mensajes_fotos.ruta. */
  export const RUTA_FOTO = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
  export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  // normalizarTextoChat y largoChat: literal del diseño 7.4 (CONTROLES, ORILLA y ORILLAS incluidas).
  export type ErrorMensaje = "CHAT_TEXTO_LARGO" | "CHAT_FOTOS_MAXIMO" | "CHAT_MENSAJE_VACIO";
  /** Normaliza y revisa en el orden de _chat_registrar_mensaje: largo, fotos y vacío. */
  export function revisarMensaje(texto: string, fotos: number): ErrorMensaje | null;
  ```
- P3·T1 agrega al final:
  ```ts
  /** `fotosPendientes`: las agregadas que no están listas (subiendo o con error). */
  export function puedeEnviar(e: {
    texto: string;
    fotosListas: number;
    fotosPendientes: number;
    enviando: boolean;
  }): boolean;
  export const BORRADORES = {
    comprobante: "Ya subí mi comprobante.",
    cancelar: "Quiero cancelar mi pedido {numero}.",
  } as const;
  export type ClaveBorrador = keyof typeof BORRADORES;
  export function esClaveBorrador(v: unknown): v is ClaveBorrador;
  /** Cambia `{numero}` por el número; sin número, «Quiero cancelar mi pedido.». */
  export function textoBorrador(clave: ClaveBorrador, numero: string | null): string;
  /** Agrega `escribir=<clave>` antes del `#`, con `?` o `&` (diseño 7.4). */
  export function hrefConBorrador(href: string, borrador: ClaveBorrador): string;
  ```
  `puedeEnviar` es verdadero si no está enviando, no hay fotos pendientes, `largoChat(normalizarTextoChat(texto)) <= MAX_TEXTO`, y el texto normalizado tiene al menos un carácter o hay al menos una foto lista.
- P6·T6 agrega al final `export function notaDeMensaje(id: number, texto: string): string;`, con las reglas del diseño 7.4 y 17.4.

**`src/lib/archivos/firma-archivo.ts`** (P3·T2) agrega al final:
```ts
/** Lo que acepta una foto del chat: las imágenes del comprobante, sin PDF (diseño 8). */
export type MimeFotoChat = Exclude<MimeComprobante, "application/pdf">;
export function esMimeFotoChat(m: string): m is MimeFotoChat;
```

**`src/lib/archivos/reducir-foto.ts`** (P3·T2). Sale de `SubirComprobante.tsx` (`const LADO_MAXIMO = 2000;` y `async function reducir(archivo: File): Promise<Blob> {`), que la importa de aquí:
```ts
export const LADO_MAXIMO = 2000;
/** El comprobante, como hoy: reduce si pasa de 2000 px y se queda con la más chica; si no puede leerla, la deja igual. */
export function reducir(archivo: File): Promise<Blob>;
/** El chat: siempre la vuelve a dibujar (lado máximo 2000 px) y la guarda en JPEG 0.85, sin metadatos.
 *  `null` si el navegador no la puede abrir (HEIC) o codificar: la caja muestra CHAT_FOTO_INVALIDA. */
export function reducir(archivo: File, opciones: { siempre: true }): Promise<Blob | null>;
```

**`src/lib/chat/fotos-servidor.ts`** (P3·T2), con `import "server-only";`:
```ts
export type FotoRevisada = { ok: true; sha256: string; mime: MimeFotoChat; tamano: number } | { ok: false };
/**
 * Baja `ruta` del depósito `mensajes` con el service role y revisa el tamaño (1 a TAMANO_MAXIMO), el tipo
 * (el de la extensión, con MIME_POR_EXTENSION) y la firma de los bytes (firmaCoincide). Si no pasa, borra el
 * archivo y regresa { ok: false }. Si pasa, regresa su sha256 en hexadecimal.
 */
export async function revisarFotoSubida(admin: SupabaseClient, ruta: string): Promise<FotoRevisada>;
```

**`src/lib/datos/acciones-chat.ts`** (P3·T3), `"use server"`, con el service role y la forma de `acciones-mi-pedido.ts`:
```ts
export async function leerMensajesAction(e: {
  numero: string | null;
  desdeId?: number;
  antesId?: number;
}): Promise<ResultadoChat<{ pagina: PaginaClienta }>>;
export async function enviarMensajeAction(e: {
  numero: string | null;
  pedido: string | null;
  texto: string;
  fotos: string[];
  vistoHasta: number;
}): Promise<ResultadoChat<{ mensajeId: number }>>;
export async function prepararFotoAction(e: {
  numero: string | null;
  mime: string;
  tamano: number;
}): Promise<ResultadoChat<{ ruta: string; token: string }>>;
export async function confirmarFotoAction(e: {
  numero: string | null;
  ruta: string;
}): Promise<ResultadoChat<{ fotoId: string }>>;
export async function marcarLeidaAction(e: { numero: string | null; hastaId: number }): Promise<ResultadoChat>;
```
Reglas, en este orden:
1. `await exigirMismoOrigen()` primero. Su `ORIGEN_INVALIDO` no se atrapa.
2. Límites por IP:
   - `enviarMensajeAction`: `limitePorIp("chat", 40, 600)`; si da falso, `CHAT_ESPERA`;
   - `prepararFotoAction`: `limitePorIp("chat_foto", 30, 600)`; si da falso, `DEMASIADOS_INTENTOS`;
   - las demás no llevan límite (diseño 10).
3. Argumentos, sin llamar a la base:
   - más de 3 fotos, `CHAT_FOTOS_MAXIMO`; una foto sin forma de `UUID`, `CHAT_FOTO_VENCIDA`;
   - `mime` que no pasa `esMimeFotoChat`, o `tamano` que no es entero de 1 a `TAMANO_MAXIMO`, `CHAT_FOTO_INVALIDA`;
   - `ruta` que no pasa `RUTA_FOTO`, `CHAT_FOTO_VENCIDA`;
   - `vistoHasta` y `hastaId` que no son enteros seguros ≥ 0 valen 0; `desdeId` y `antesId` que no son enteros seguros > 0 no se mandan.
4. Acceso: `{ p_numero: numero, p_token: numero ? await leerTokenPedido(numero) : null, p_auth_uid: usuario?.id ?? null }`, con `obtenerUsuario()`. Con `numero` nulo y sin sesión, `SIN_ACCESO` sin llamar a la base.
5. RPC con nombre literal (G25):
   - `leerMensajesAction` → `mensajes_clienta`, con `p_desde_id` y `p_antes_id`;
   - `enviarMensajeAction` → `enviar_mensaje_clienta`, con `p_pedido_numero: pedido`, `p_texto: normalizarTextoChat(texto)` (el vacío no se rechaza), `p_fotos` y `p_visto_hasta`;
   - `prepararFotoAction` → `autorizar_foto_clienta`, con `p_mime` y `p_tamano`. Con la `ruta` que regresa, `createSignedUploadUrl(ruta, { upsert: false })` en el depósito `mensajes`. Si la firma falla, Sentry `chat.foto.firma` y `ERROR_DESCONOCIDO`;
   - `confirmarFotoAction`: primero `revisarFotoSubida(admin, ruta)`; si no pasa, `CHAT_FOTO_INVALIDA`. Si pasa, `registrar_foto_clienta` con `p_ruta` y `p_sha256` → `{ fotoId: foto_id }`. La base revisa que la foto sea de su conversación;
   - `marcarLeidaAction` → `marcar_leida_clienta`, con `p_hasta_id`.
6. Errores:
   - `{ ok: false, error }` de la base da `{ ok: false, codigo: error, error: mensajeDeError(error) }`;
   - un error de PostgREST se lee con `codigoDe(message)`;
   - sin código conocido, Sentry `chat.<nombre de la función>` y `ERROR_DESCONOCIDO`.
7. Sin `after()`, `updateTag` ni `revalidateTag` (G16). No manda avisos: los manda la bandeja a los 15 minutos.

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


### 5.9 Vista, canal, componentes, páginas y rutas

**`src/lib/chat/vista.ts`** (puro). P3·T5 lo crea con `vistaDeClienta`; P4·T4 suma `vistaDePanel` al final (D19):
```ts
export interface MensajeVista {
  id: number;
  /** Del lado de quien mira: la clienta en la tienda web, la tienda en el panel. */
  mio: boolean;
  firma: string;
  texto: string;
  creadoEn: string;
  /** «Sobre el pedido SK-01023»; `href` nulo donde no se enlaza. */
  pedido: { numero: string; href: string | null } | null;
  fotos: string[];
}
export interface PaginaVista {
  conversacionId: string | null;
  mensajes: MensajeVista[];
  hayAnteriores: boolean;
  fotosUsadas: number;
}
/** `numero`: el del enlace; nulo en «Mi cuenta → Mensajes». */
export function vistaDeClienta(p: PaginaClienta, numero: string | null): PaginaVista;
export function vistaDePanel(c: ConversacionPanel): PaginaVista;
```
- `vistaDeClienta`:
  - `mio` si `autor === "clienta"`; `firma` «Tú» o «Saskesita»;
  - `pedido.href`: con `numero` nulo (la cuenta), `/cuenta/pedidos/${encodeURIComponent(pedido_numero)}`; en el enlace, nulo;
  - `fotosUsadas`: `conversacion?.fotos_usadas ?? 0`.
- `vistaDePanel`:
  - `mio` si `autor === "tienda"`;
  - la tienda firma «Saskesita · contestó {personal_nombre}», o «Saskesita» sin nombre;
  - la clienta firma con `clienta.nombre`; sin nombre, «Invitada» si `clienta.invitada` y «Clienta» si no;
  - `pedido.href`: `/panel/pedidos/${pedido_id}`.

**`src/lib/chat/canal.ts`.** Sin `"use server"` ni `server-only`: lo importa `Conversacion`, que es de cliente. Importa las acciones de 5.8 y `vista.ts`. **No** importa `rutaPedido` (`src/lib/acceso/cookie.ts` es `server-only`): arma la ruta él mismo. P3·T5 lo crea así:
```ts
export type ClaveCanal = { lado: "clienta"; numero: string | null };
export type RespuestaCanal<T> = { ok: true; datos: T } | { ok: false; codigo: string; error: string };
export interface CanalChat {
  leer(e: { desdeId?: number; antesId?: number }): Promise<RespuestaCanal<PaginaVista>>;
  /** `pedido`: el número (clienta) o el id (panel) del pedido marcado; nulo, ninguno. */
  enviar(e: {
    pedido: string | null;
    texto: string;
    fotos: string[];
    vistoHasta: number;
  }): Promise<RespuestaCanal<{ mensajeId: number }>>;
  prepararFoto(e: { mime: string; tamano: number }): Promise<RespuestaCanal<{ ruta: string; token: string }>>;
  confirmarFoto(ruta: string): Promise<RespuestaCanal<{ fotoId: string }>>;
  /** Nunca falla a la vista: un error se ignora y la siguiente lectura lo vuelve a intentar. */
  marcarLeida(hastaId: number): Promise<void>;
  urlFoto(fotoId: string): string;
}
export function canalClienta(numero: string | null): CanalChat;
export function canalDe(clave: ClaveCanal): CanalChat {
  return canalClienta(clave.numero);
}
```
- `canalClienta(numero)` llama las cinco acciones de `acciones-chat.ts` con ese `numero`. `leer` convierte con `vistaDeClienta(pagina, numero)`.
- `urlFoto`: con `numero`, `/pedido/${encodeURIComponent(numero)}/mensajes/foto/${id}`; sin él, `/cuenta/mensajes/foto/${id}`.
- P4·T4 cambia dos líneas y suma `canalPanel` al final:
  - `export type ClaveCanal = { lado: "clienta"; numero: string | null };` pasa a `export type ClaveCanal = { lado: "clienta"; numero: string | null } | { lado: "panel"; conversacionId: string };`;
  - `  return canalClienta(clave.numero);` pasa a `  return clave.lado === "panel" ? canalPanel(clave.conversacionId) : canalClienta(clave.numero);`;
  - `export function canalPanel(conversacionId: string): CanalChat`: las acciones de `acciones-chat-panel.ts`, `leer` con `vistaDePanel`, y `urlFoto` `/panel/mensajes/foto/${id}`.

**`src/components/chat/Conversacion.tsx`** (`"use client"`). P3·T5 lo deja completo, con todo lo del panel (D18); P4 solo lo usa:
```ts
export interface PropsConversacion {
  clave: ClaveCanal;
  /** La primera página, ya convertida en el servidor. */
  inicial: PaginaVista;
  /** Panel: la lista «Sobre el pedido» (valor = id del pedido, etiqueta = número). */
  pedidos?: { valor: string; etiqueta: string }[];
  /** Panel: el id de `?pedido=` si está en `pedidos`. Cuenta: el número de `?pedido=` ya revisado (el chip «Sobre el pedido … · Quitar»). */
  pedidoInicial?: string | null;
  /** El texto con que empieza la caja (`textoBorrador`). Nunca texto de la URL. */
  borrador?: string | null;
  /** Panel con la tienda apagada: en lugar de la caja, «La tienda está apagada: por ahora no se pueden mandar mensajes.». */
  apagada?: boolean;
}
export function Conversacion(p: PropsConversacion): React.JSX.Element;
```
- Sin mensajes: «Todavía no hay mensajes. ¿En qué te ayudamos?» con `lado: "clienta"`; «Todavía no hay mensajes.» con `lado: "panel"`.
- Solo con `lado: "clienta"` pinta las dos líneas de la caja (comprobante y CLABE, diseño 4.3) y `<AvisoSimplificado contexto="mensajes" />`.
- Lee cada 10 s (`INTERVALO_MS`) con la pestaña visible y al volver a ella; marca leído hasta el último mensaje que mostró; «Ver mensajes anteriores» lee con `antesId`. Nunca recarga la página (G23).
- Sube las fotos con `reducir(archivo, { siempre: true })`, `canal.prepararFoto`, `import("@/lib/supabase/client")` dinámico, `uploadToSignedUrl(ruta, token, blob, { contentType: "image/jpeg" })` y `canal.confirmarFoto`. El `mime` y el `tamano` que manda son los del `blob` reducido.
- `Burbuja`, `CajaMensaje` y `VisorFoto` son de la parte 3: sus props las decide P3·T5 y solo las usa `Conversacion`.

**`src/components/chat/SeccionMensajesPedido.tsx`** (P3·T6):
```ts
/** La sección id="mensajes" «Mensajes con la tienda» de «Mi pedido» (enlace). */
export function SeccionMensajesPedido(p: {
  numero: string;
  chat: ChatDeMiPedido;
  borrador: string | null;
  horario: string | null;
}): React.JSX.Element;
/** «Saskesita te contestó · Leer» (o «Saskesita te escribió · Leer» si `clienta_escribio` es falso), a #mensajes. Nulo sin nada por leer. */
export function AvisoMensajesPedido(p: { pagina: PaginaClienta }): React.JSX.Element | null;
```
- Con `{ enCuenta: true }`, la sección dice «Este pedido es de una cuenta. Escríbenos desde Mi cuenta → Mensajes», con el enlace `/cuenta/mensajes?pedido=${encodeURIComponent(numero)}`.
- El aviso sale si `pagina.conversacion?.sin_leer` es mayor que 0.

**`VistaMiPedido`** (P3·T6) suma dos props opcionales, `chat?: ChatDeMiPedido | null` y `borrador?: string | null`. `ctx.chat` (la prop nueva de `ContextoMiPedido`, `chat?: { href: string } | null`) se arma así:
- con `config.pedidoConfiableActivo` falso: `null`;
- `contexto="cuenta"`: ``{ href: `/cuenta/mensajes?pedido=${encodeURIComponent(mi.numero)}` }``;
- `contexto="enlace"`: con `chat` nulo, `null` (la lectura falló: «Mi pedido» se queda con WhatsApp); con `{ enCuenta: true }`, el `href` de la cuenta; si no, ``{ href: `/pedido/${encodeURIComponent(mi.numero)}#mensajes` }``. El enlace se arma en línea, sin `rutaPedido`: `src/lib/acceso/cookie.ts` importa `server-only`, y las pruebas unitarias que pintan `VistaMiPedido` dejarían de cargar (corregido el 2026-12-29).

Dónde va cada cosa (anclas de la sección 6):
- `<AvisoMensajesPedido>`, solo en el enlace y con la página, inmediatamente después de la línea `    <div className={contexto === "enlace" ? "mx-auto max-w-[820px] px-4 py-10 sm:px-7" : ""}>`;
- `<SeccionMensajesPedido>` (enlace) o el enlace «Escríbenos sobre este pedido» a `ctx.chat.href` (cuenta), solo con `ctx.chat`, inmediatamente antes de la línea ``      <section className={`mb-[22px] ${SECCION}`}>``.

**`src/app/(tienda)/pedido/[numero]/page.tsx`** (P3·T6): recibe `searchParams: Promise<{ escribir?: string }>`; con `config.pedidoConfiableActivo`, `chat = await leerChatClienta(numero)` (si no, `null`); `borrador = esClaveBorrador(escribir) ? textoBorrador(escribir, mi.numero) : null`; y le pasa `chat` y `borrador` a `VistaMiPedido`.

**`src/app/(tienda)/cuenta/mensajes/page.tsx`** (P3·T7):
- `metadata.title`: «Mensajes · Saskesita». `searchParams: Promise<{ pedido?: string; escribir?: string }>`.
- Tienda apagada: «Muy pronto podrás escribirnos aquí. Mientras, escríbenos por WhatsApp.», con el enlace de `config.contacto?.whatsapp`.
- Encendida:
  - el título «Mensajes con Saskesita» y, con horario, «Contestamos {horario}»;
  - `leerChatClienta(null)`; si regresa `null` (o `{ enCuenta: true }`, que con `null` no pasa), la conversación vacía;
  - `pedido` se revisa con `leerMiPedido(pedido, { soloSesion: true })`: si regresa `mi`, va en `pedidoInicial`; si no, nada;
  - `borrador`: `textoBorrador(escribir, <el número revisado o null>)` si `esClaveBorrador(escribir)`;
  - `<Conversacion clave={{ lado: "clienta", numero: null }} inicial={vistaDeClienta(pagina, null)} … />`.

**`NavLateral`** (P3·T7): `export function NavLateral({ conMensajes = false }: { conMensajes?: boolean })`. Con `conMensajes`, el renglón `{ href: "/cuenta/mensajes", icono: "mensaje", texto: "Mensajes" }` va segundo, después de «Mis pedidos». El layout de la cuenta le pasa `conMensajes={config.pedidoConfiableActivo}`, con `obtenerConfigCheckout()`.

**Rutas de foto.** Las tres responden como `src/app/panel/comprobantes/[id]/archivo/route.ts`: `VIGENCIA_S = 120`, `Cache-Control: no-store` en toda respuesta y 302 a la URL firmada.
- `src/app/(tienda)/pedido/[numero]/mensajes/foto/[id]/route.ts` (P3·T4): `params: Promise<{ numero: string; id: string }>`. Con el service role: `rpc("foto_clienta", { p_numero, p_token: await leerTokenPedido(numero), p_auth_uid, p_foto_id })`; con `ok`, firma la `ruta` en el depósito `mensajes`.
- `src/app/(tienda)/cuenta/mensajes/foto/[id]/route.ts` (P3·T4): `params: Promise<{ id: string }>`. Sin sesión, 404 sin llamar a la base; con sesión, `foto_clienta` con `p_numero: null` y `p_token: null`.
- `src/app/panel/mensajes/foto/[id]/route.ts` (P4·T3): con la sesión. `id` sin forma de uuid, 404; `esPersonal` falso, 403; lee `ruta` de `mensajes_fotos` con la sesión y `.not("sha256", "is", null)` (sin fila, o una foto autorizada sin `sha256`, 404) y firma con la sesión (política `mensajes_select_personal`).
- En las dos de la clienta, cualquier otra cosa (id sin forma de uuid, sin service role, `ok` falso, error de la base o de la firma) da 404.


### 5.12 Ayudantes de prueba (los que usa esta parte)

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


**`tests/helpers/imagenes.ts`** (P3·T9) suma:
```ts
/** Movida tal cual de tests/subida-celular.encendido-movil.spec.ts (que ahora la importa de aquí). */
export async function imagenDeRuido(page: Page, ancho: number, alto: number, mime: string, calidad: number): Promise<Buffer>;
/** El mismo JPEG con un segmento APP1 «Exif» con coordenadas GPS. */
export function conExifGps(jpeg: Buffer): Buffer;
/** Si el JPEG trae un segmento APP1 «Exif». */
export function tieneExif(bytes: Uint8Array): boolean;
```

**`tests/unit/rpc-revocadas.test.ts`** (P3·T4): una prueba nueva, al final del `describe`, que compara listas ordenadas (`.sort()`) de rutas relativas a `src`:
- `mensajes_clienta`: `lib/chat/leer.ts` y `lib/datos/acciones-chat.ts`;
- `enviar_mensaje_clienta`, `autorizar_foto_clienta`, `registrar_foto_clienta` y `marcar_leida_clienta`: `lib/datos/acciones-chat.ts`;
- `foto_clienta`: `app/(tienda)/cuenta/mensajes/foto/[id]/route.ts` y `app/(tienda)/pedido/[numero]/mensajes/foto/[id]/route.ts`.

**E2E que crecen en varias partes.** La parte que crea un spec deja un solo `test.describe` principal. Las que siguen agregan sus `test(…)` al final de ese `describe`, inmediatamente antes de su `});` de cierre, sin tocar los que ya están.

**E2E con la tienda encendida y apagada.**
- Toda prueba que llame a `apagarTienda()` (`tests/helpers/encendido.ts`) para comprobar algo «apagado» lleva `test.skip(TIENDA_ENCENDIDA, …)` (`tests/helpers/entorno.ts`). Sin eso, la corrida nocturna (`TIENDA_ENCENDIDA=1`) la rompe, porque `apagarTienda` regresa a la configuración del globalSetup, que ya está encendida.
- Toda orden que corre los proyectos `encendido` o `encendido-movil` lleva `PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=` (G11), y su «Esperado» pide «ninguna saltada». `CRON_SECRET=desechable-chat` es el único valor desechable de todos los planes: no dispara gitleaks.
- Toda orden con `TIENDA_ENCENDIDA=1` (la pasada encendida de cualquier proyecto, como `compra-topes.dinero.spec.ts` en P3·T8 y P3·T10) lleva también `--workers 1` y `PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`. Sin ellas, el globalSetup (`tests/global-encendida.ts`, que llama a `revisarOrdenEncendida` de `tests/helpers/guardas-encendida.ts`) se niega con «No se encendió nada.» y la orden falla.


## Tareas

Todos los comandos corren desde `saskesita/`, con `export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH` antes (G9). Los `git add` y `git commit` del paso 5 de cada tarea corren desde la raíz del worktree (`cd ..`), con las rutas del Mapa de archivos. Antes de cada prueba de base, `npx supabase status` debe mostrar la API en 54331 y la base en 54332 (G8).

### Task 1: Reglas de la caja

**Files:**
- Modify: `saskesita/src/lib/chat/reglas.ts`. Ancla: el final del archivo, después de la línea `  return null;` y su `}` de cierre de `export function revisarMensaje(texto: string, fotos: number): ErrorMensaje | null {` (P1·T2). Se agrega debajo, sin tocar nada de arriba.
- Modify: `saskesita/tests/unit/chat-reglas.test.ts`. Ancla: el final del archivo, después del `});` de cierre de `describe("reglas del chat: texto, largo y revisión (P1·T2)", () => {`. Se agrega un `import` y un `describe` nuevos al final.

**Interfaces:**
- Consumes: `MAX_TEXTO`, `normalizarTextoChat` y `largoChat` (5.8, P1·T2).
- Produces: `puedeEnviar`, `BORRADORES`, `ClaveBorrador`, `esClaveBorrador`, `textoBorrador` y `hrefConBorrador` (5.8).

- [ ] **Step 1: La prueba que falla**

Agregar al final de `saskesita/tests/unit/chat-reglas.test.ts`:

```ts
import {
  BORRADORES,
  esClaveBorrador,
  hrefConBorrador,
  puedeEnviar,
  textoBorrador,
} from "@/lib/chat/reglas";

describe("reglas de la caja de la clienta (P3·T1)", () => {
  const base = { texto: "", fotosListas: 0, fotosPendientes: 0, enviando: false };

  it("puedeEnviar: con texto sí; vacío y sin fotos no", () => {
    expect(puedeEnviar({ ...base, texto: "Hola" })).toBe(true);
    expect(puedeEnviar(base)).toBe(false);
  });

  it("puedeEnviar: lo que se quita al normalizar no cuenta como texto", () => {
    expect(puedeEnviar({ ...base, texto: "  ​\n\t " })).toBe(false);
    expect(puedeEnviar({ ...base, texto: "\r\n" })).toBe(false);
  });

  it("puedeEnviar: con solo fotos listas sí", () => {
    expect(puedeEnviar({ ...base, fotosListas: 1 })).toBe(true);
    expect(puedeEnviar({ ...base, fotosListas: 3 })).toBe(true);
  });

  it("puedeEnviar: no mientras envía ni con una foto pendiente", () => {
    expect(puedeEnviar({ ...base, texto: "Hola", enviando: true })).toBe(false);
    expect(puedeEnviar({ ...base, texto: "Hola", fotosListas: 1, fotosPendientes: 1 })).toBe(false);
  });

  it("puedeEnviar: 2,000 puntos de código sí, 2,001 no; un emoji cuenta 1", () => {
    expect(puedeEnviar({ ...base, texto: "a".repeat(2000) })).toBe(true);
    expect(puedeEnviar({ ...base, texto: "a".repeat(2001) })).toBe(false);
    expect(puedeEnviar({ ...base, texto: "\u{1F600}".repeat(2000) })).toBe(true);
    expect(puedeEnviar({ ...base, texto: "\u{1F600}".repeat(2001) })).toBe(false);
  });

  it("BORRADORES: los dos textos del diseño 7.4", () => {
    expect(BORRADORES).toEqual({
      comprobante: "Ya subí mi comprobante.",
      cancelar: "Quiero cancelar mi pedido {numero}.",
    });
  });

  it("esClaveBorrador: solo las dos claves", () => {
    expect(esClaveBorrador("comprobante")).toBe(true);
    expect(esClaveBorrador("cancelar")).toBe(true);
    for (const v of ["", "Cancelar", "toString", "constructor", "__proto__", "hola", 1, null, undefined, ["cancelar"]]) {
      expect(esClaveBorrador(v)).toBe(false);
    }
  });

  it("textoBorrador: con número lo pone; sin número, la frase sin hueco", () => {
    expect(textoBorrador("cancelar", "SK-01023")).toBe("Quiero cancelar mi pedido SK-01023.");
    expect(textoBorrador("cancelar", null)).toBe("Quiero cancelar mi pedido.");
    expect(textoBorrador("comprobante", "SK-01023")).toBe("Ya subí mi comprobante.");
    expect(textoBorrador("comprobante", null)).toBe("Ya subí mi comprobante.");
  });

  it("hrefConBorrador: antes del #, con ? o con &", () => {
    expect(hrefConBorrador("/pedido/SK-01023#mensajes", "cancelar")).toBe("/pedido/SK-01023?escribir=cancelar#mensajes");
    expect(hrefConBorrador("/cuenta/mensajes?pedido=SK-01023", "cancelar")).toBe(
      "/cuenta/mensajes?pedido=SK-01023&escribir=cancelar",
    );
    expect(hrefConBorrador("/pedido/SK-01023", "comprobante")).toBe("/pedido/SK-01023?escribir=comprobante");
    expect(hrefConBorrador("/cuenta/mensajes?pedido=SK-01023#mensajes", "comprobante")).toBe(
      "/cuenta/mensajes?pedido=SK-01023&escribir=comprobante#mensajes",
    );
  });
});
```

- [ ] **Step 2: Correrla y verla fallar**

Run: `npx vitest run --project unit tests/unit/chat-reglas.test.ts`
Expected: FAIL en el `describe` nuevo, con `TypeError: puedeEnviar is not a function` (y lo mismo con las otras cuatro); el `describe` de P1·T2 sigue en verde. `npx tsc --noEmit` también falla con `Module '"@/lib/chat/reglas"' has no exported member 'puedeEnviar'`.

- [ ] **Step 3: El código mínimo**

Agregar al final de `saskesita/src/lib/chat/reglas.ts`:

```ts
/** `fotosPendientes`: las agregadas que no están listas (subiendo o con error). */
export function puedeEnviar(e: {
  texto: string;
  fotosListas: number;
  fotosPendientes: number;
  enviando: boolean;
}): boolean {
  if (e.enviando || e.fotosPendientes > 0) return false;
  const t = normalizarTextoChat(e.texto);
  if (largoChat(t) > MAX_TEXTO) return false;
  return t !== "" || e.fotosListas > 0;
}

/** Los textos con que puede empezar la caja (diseño 7.4). Nunca texto de la URL. */
export const BORRADORES = {
  comprobante: "Ya subí mi comprobante.",
  cancelar: "Quiero cancelar mi pedido {numero}.",
} as const;
export type ClaveBorrador = keyof typeof BORRADORES;

export function esClaveBorrador(v: unknown): v is ClaveBorrador {
  return typeof v === "string" && Object.hasOwn(BORRADORES, v);
}

/** Cambia `{numero}` por el número; sin número, «Quiero cancelar mi pedido.». */
export function textoBorrador(clave: ClaveBorrador, numero: string | null): string {
  const t: string = BORRADORES[clave];
  return numero ? t.replace("{numero}", numero) : t.replace(" {numero}", "");
}

/** Agrega `escribir=<clave>` antes del `#`, con `?` o `&` (diseño 7.4). */
export function hrefConBorrador(href: string, borrador: ClaveBorrador): string {
  const gato = href.indexOf("#");
  const ruta = gato === -1 ? href : href.slice(0, gato);
  const ancla = gato === -1 ? "" : href.slice(gato);
  return `${ruta}${ruta.includes("?") ? "&" : "?"}escribir=${borrador}${ancla}`;
}
```

- [ ] **Step 4: Correrla y verla pasar**

Run: `npx vitest run --project unit tests/unit/chat-reglas.test.ts && npx tsc --noEmit && npx eslint src/lib/chat/reglas.ts tests/unit/chat-reglas.test.ts`
Expected: PASS, los dos `describe`; `tsc` y `eslint` sin errores.

- [ ] **Step 5: Commit**

```bash
git add saskesita/src/lib/chat/reglas.ts saskesita/tests/unit/chat-reglas.test.ts
git commit -m "$(cat <<'MSG'
feat(chat): reglas de la caja (puedeEnviar y borradores)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 2: Fotos: reducirlas en el navegador y revisarlas en el servidor

**Files:**
- Create: `saskesita/src/lib/archivos/reducir-foto.ts`
- Create: `saskesita/src/lib/chat/fotos-servidor.ts`
- Create: `saskesita/tests/unit/reducir-foto.test.ts`
- Create: `saskesita/tests/integracion/chat-fotos.test.ts`
- Modify: `saskesita/src/components/pedido/SubirComprobante.tsx`:
  - ancla 1, la línea `import { confirmarSubidaAction, prepararSubidaAction } from "@/lib/datos/acciones-mi-pedido";` (`:10`): se agrega antes `import { reducir } from "@/lib/archivos/reducir-foto";`;
  - ancla 2, desde la línea `const LADO_MAXIMO = 2000;` (`:20`) hasta el `}` de cierre de `async function reducir(archivo: File): Promise<Blob> {` (`:22-36`), con la línea en blanco que sigue: se borran. La línea `const ACEPTA = Object.keys(EXTENSION_POR_MIME).join(",");` (`:19`) se queda. La llamada `      const cuerpo = await reducir(archivo);` (`:72`) no cambia.
- Modify: `saskesita/src/lib/archivos/firma-archivo.ts`. Ancla: el final del archivo, después del `}` de cierre de `export function firmaCoincide(b: Uint8Array, mime: MimeComprobante): boolean {` (`:30-44`).

**Interfaces:**
- Consumes: `RUTA_FOTO` (5.8, P1·T2); `MIME_POR_EXTENSION`, `TAMANO_MAXIMO`, `firmaCoincide` y `MimeComprobante` de `firma-archivo.ts`; en la prueba de integración, `bytesFoto`, `subirAlDeposito`, `sembrarConversacion`, `sembrarFoto`, `borrarFotosChatDePrueba`, `encenderEn`, `rpcEn` y `accesoChat` (5.12, P1), `autorizar_foto_clienta` y `registrar_foto_clienta` (5.3, 10 y 11).
- Produces: `LADO_MAXIMO` y `reducir` (5.8, `reducir-foto.ts`); `MimeFotoChat` y `esMimeFotoChat` (5.8); `FotoRevisada` y `revisarFotoSubida` (5.8).

- [ ] **Step 1: Las pruebas que fallan**

Crear `saskesita/tests/unit/reducir-foto.test.ts`:

```ts
/**
 * `reducir` (diseño 8 y 15.1; contrato 5.8). Corre en node: el lienzo y createImageBitmap son dobles
 * que anotan con qué tamaño, tipo y calidad se codificó.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { esMimeFotoChat } from "@/lib/archivos/firma-archivo";
import { LADO_MAXIMO, reducir } from "@/lib/archivos/reducir-foto";

interface Codificada {
  ancho: number;
  alto: number;
  tipo: string | undefined;
  calidad: number | undefined;
  fondoBlanco: boolean;
}

/** Un navegador de mentira: abre una imagen de `ancho`×`alto` y codifica lo que se dibuja. */
function navegador(o: {
  ancho: number;
  alto: number;
  abre?: boolean;
  /** El tipo con que sale `toBlob`; por omisión, el que se pidió. `null`: no codifica. */
  salida?: string | null;
  tamanoSalida?: number;
}): { codificadas: Codificada[]; abrir: ReturnType<typeof vi.fn> } {
  const codificadas: Codificada[] = [];
  const abrir = vi.fn(async () => {
    if (o.abre === false) throw new Error("formato no soportado");
    return { width: o.ancho, height: o.alto, close: vi.fn() };
  });
  vi.stubGlobal("createImageBitmap", abrir);
  vi.stubGlobal("document", {
    createElement(etiqueta: string) {
      if (etiqueta !== "canvas") throw new Error(`createElement(${etiqueta})`);
      let fondoBlanco = false;
      const pincel = {
        fillStyle: "",
        fillRect() {
          fondoBlanco = pincel.fillStyle === "#ffffff";
        },
        drawImage: vi.fn(),
      };
      const lienzo = {
        width: 0,
        height: 0,
        getContext: (tipo: string) => (tipo === "2d" ? pincel : null),
        toBlob(cb: (b: Blob | null) => void, tipo?: string, calidad?: number) {
          codificadas.push({ ancho: lienzo.width, alto: lienzo.height, tipo, calidad, fondoBlanco });
          const sale = o.salida === undefined ? (tipo ?? "image/png") : o.salida;
          cb(sale === null ? null : new Blob([new Uint8Array(o.tamanoSalida ?? 100)], { type: sale }));
        },
      };
      return lienzo;
    },
  });
  return { codificadas, abrir };
}

const archivo = (tipo: string, bytes = 6 * 1024 * 1024, nombre = "foto") =>
  new File([new Uint8Array(bytes)], nombre, { type: tipo });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("reducir-foto: el chat (siempre)", () => {
  it("el lado máximo es 2000", () => {
    expect(LADO_MAXIMO).toBe(2000);
  });

  it("una foto de 4032×3024 sale en JPEG 0.85 de 2000×1500, con fondo blanco", async () => {
    const { codificadas } = navegador({ ancho: 4032, alto: 3024 });
    const blob = await reducir(archivo("image/jpeg"), { siempre: true });
    expect(blob?.type).toBe("image/jpeg");
    expect(codificadas).toEqual([{ ancho: 2000, alto: 1500, tipo: "image/jpeg", calidad: 0.85, fondoBlanco: true }]);
  });

  it("vertical: 3024×4032 sale de 1500×2000", async () => {
    const { codificadas } = navegador({ ancho: 3024, alto: 4032 });
    await reducir(archivo("image/png"), { siempre: true });
    expect(codificadas[0]).toMatchObject({ ancho: 1500, alto: 2000, tipo: "image/jpeg" });
  });

  it("una chica también se vuelve a dibujar (así pierde sus metadatos) y sale en JPEG", async () => {
    const { codificadas } = navegador({ ancho: 800, alto: 600, tamanoSalida: 999_999 });
    const blob = await reducir(archivo("image/webp", 1000), { siempre: true });
    expect(blob?.type).toBe("image/jpeg");
    expect(codificadas).toEqual([{ ancho: 800, alto: 600, tipo: "image/jpeg", calidad: 0.85, fondoBlanco: true }]);
  });

  it("si el navegador no la puede abrir (HEIC), null", async () => {
    navegador({ ancho: 1, alto: 1, abre: false });
    expect(await reducir(archivo("image/heic"), { siempre: true })).toBeNull();
  });

  it("si no la puede codificar, o no la codifica en JPEG, null", async () => {
    navegador({ ancho: 4032, alto: 3024, salida: null });
    expect(await reducir(archivo("image/jpeg"), { siempre: true })).toBeNull();
    vi.unstubAllGlobals();
    navegador({ ancho: 4032, alto: 3024, salida: "image/png" });
    expect(await reducir(archivo("image/jpeg"), { siempre: true })).toBeNull();
  });
});

describe("reducir-foto: el comprobante, como hoy", () => {
  it("una foto grande se reduce a 2000 px en su mismo tipo y gana la más chica", async () => {
    const { codificadas } = navegador({ ancho: 4032, alto: 3024, tamanoSalida: 1000 });
    const original = archivo("image/png");
    const blob = await reducir(original);
    expect(codificadas).toEqual([{ ancho: 2000, alto: 1500, tipo: "image/png", calidad: 0.85, fondoBlanco: false }]);
    expect(blob).not.toBe(original);
    expect(blob.size).toBe(1000);
  });

  it("si la reducida pesa más, se queda la original", async () => {
    navegador({ ancho: 4032, alto: 3024, tamanoSalida: 7 * 1024 * 1024 });
    const original = archivo("image/jpeg");
    expect(await reducir(original)).toBe(original);
  });

  it("una de 2000 px o menos no se toca", async () => {
    const { codificadas } = navegador({ ancho: 2000, alto: 1000 });
    const original = archivo("image/jpeg");
    expect(await reducir(original)).toBe(original);
    expect(codificadas).toEqual([]);
  });

  it("un PDF no se abre, y una que no se puede abrir se queda igual", async () => {
    const { abrir } = navegador({ ancho: 4032, alto: 3024 });
    const pdf = archivo("application/pdf");
    expect(await reducir(pdf)).toBe(pdf);
    expect(abrir).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    navegador({ ancho: 1, alto: 1, abre: false });
    const rara = archivo("image/jpeg");
    expect(await reducir(rara)).toBe(rara);
  });

  it("SubirComprobante ya no tiene su propia copia: la importa de reducir-foto", () => {
    const fuente = readFileSync(join(process.cwd(), "src/components/pedido/SubirComprobante.tsx"), "utf8");
    expect(fuente).toContain('import { reducir } from "@/lib/archivos/reducir-foto";');
    expect(fuente).not.toContain("async function reducir(");
    expect(fuente).not.toContain("const LADO_MAXIMO");
  });
});

describe("esMimeFotoChat: las imágenes del comprobante, sin PDF", () => {
  it("jpeg, png y webp sí; PDF, HEIC y lo demás no", () => {
    expect(["image/jpeg", "image/png", "image/webp"].every(esMimeFotoChat)).toBe(true);
    for (const m of ["application/pdf", "image/heic", "image/gif", "", "toString", "image/JPEG"]) {
      expect(esMimeFotoChat(m)).toBe(false);
    }
  });
});
```

Crear `saskesita/tests/integracion/chat-fotos.test.ts`:

```ts
/**
 * `revisarFotoSubida` contra el depósito `mensajes` de la Supabase local (diseño 8 y 15.1: bytes que no son
 * lo que dicen, ruta de otra conversación y sha256). La tienda se enciende solo dentro de la transacción (G6).
 */
import { createHash, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { revisarFotoSubida } from "@/lib/chat/fotos-servidor";
import {
  accesoChat,
  borrarFotosChatDePrueba,
  bytesFoto,
  encenderEn,
  rpcEn,
  sembrarConversacion,
  sembrarFoto,
  subirAlDeposito,
} from "../helpers/chat";
import { admin } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion, pedidoConToken } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const rutaNueva = (ext: "jpg" | "png" | "webp" = "jpg") => `${randomUUID()}/${randomUUID()}.${ext}`;
async function existe(ruta: string): Promise<boolean> {
  const { data } = await admin().storage.from("mensajes").download(ruta);
  return data !== null;
}

describe.skipIf(!credencialesPresentes())("Integración · fotos del chat (P3·T2)", () => {
  afterAll(async () => {
    await borrarFotosChatDePrueba();
    await limpiarTodo();
  });

  it("una foto que es lo que dice pasa, con su sha256 y su tamaño, y se queda en el depósito", async () => {
    const ruta = rutaNueva("jpg");
    const bytes = bytesFoto("image/jpeg");
    await subirAlDeposito(ruta, bytes, "image/jpeg");
    expect(await revisarFotoSubida(admin(), ruta)).toEqual({
      ok: true,
      sha256: sha(bytes),
      mime: "image/jpeg",
      tamano: bytes.length,
    });
    expect(await existe(ruta)).toBe(true);
  });

  it("png y webp también pasan, con el tipo de su extensión", async () => {
    for (const [ext, mime] of [
      ["png", "image/png"],
      ["webp", "image/webp"],
    ] as const) {
      const ruta = rutaNueva(ext);
      const bytes = bytesFoto(mime);
      await subirAlDeposito(ruta, bytes, mime);
      expect(await revisarFotoSubida(admin(), ruta)).toMatchObject({ ok: true, mime, sha256: sha(bytes) });
    }
  });

  it("bytes de PNG en una ruta .jpg: no pasa y se borra", async () => {
    const ruta = rutaNueva("jpg");
    await subirAlDeposito(ruta, bytesFoto("image/png"), "image/jpeg");
    expect(await revisarFotoSubida(admin(), ruta)).toEqual({ ok: false });
    expect(await existe(ruta)).toBe(false);
  });

  it("guardada con otro tipo del que dice su extensión: no pasa y se borra", async () => {
    const ruta = rutaNueva("jpg");
    await subirAlDeposito(ruta, bytesFoto("image/jpeg"), "image/webp");
    expect(await revisarFotoSubida(admin(), ruta)).toEqual({ ok: false });
    expect(await existe(ruta)).toBe(false);
  });

  it("una ruta sin archivo no pasa", async () => {
    expect(await revisarFotoSubida(admin(), rutaNueva("jpg"))).toEqual({ ok: false });
  });

  it("una ruta sin la forma de RUTA_FOTO no pasa y no toca el depósito", async () => {
    const from = vi.fn();
    const falso = { storage: { from } } as unknown as SupabaseClient;
    for (const ruta of ["../x.jpg", `${randomUUID()}/${randomUUID()}.pdf`, `${randomUUID()}.jpg`, ""]) {
      expect(await revisarFotoSubida(falso, ruta)).toEqual({ ok: false });
    }
    expect(from).not.toHaveBeenCalled();
  });

  it("la ruta de otra conversación da CHAT_FOTO_VENCIDA; la suya se registra con su sha256 y su tamaño", async () => {
    const suyo = await pedidoConToken();
    const otro = await pedidoConToken();
    const bytes = bytesFoto("image/jpeg");
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const acceso = accesoChat({ numero: suyo.numero, token: suyo.token });
      const aut = await rpcEn<{ ok: boolean; ruta: string }>(c, "servidor", "autorizar_foto_clienta", {
        ...acceso,
        p_mime: "image/jpeg",
        p_tamano: bytes.length,
      });
      expect(aut.error).toBeNull();
      expect(aut.data?.ok).toBe(true);
      const suya = aut.data!.ruta;

      const ajena = await sembrarFoto({ conversacionId: await sembrarConversacion({ pedidoId: otro.id }, c) }, c);
      await subirAlDeposito(ajena.ruta, bytesFoto("image/jpeg"), "image/jpeg");
      const revAjena = await revisarFotoSubida(admin(), ajena.ruta);
      expect(revAjena.ok).toBe(true);
      const vencida = await rpcEn(c, "servidor", "registrar_foto_clienta", {
        ...acceso,
        p_ruta: ajena.ruta,
        p_sha256: revAjena.ok ? revAjena.sha256 : "",
      });
      expect(vencida.data).toEqual({ ok: false, error: "CHAT_FOTO_VENCIDA" });

      await subirAlDeposito(suya, bytes, "image/jpeg");
      const rev = await revisarFotoSubida(admin(), suya);
      expect(rev).toMatchObject({ ok: true, sha256: sha(bytes), tamano: bytes.length });
      const reg = await rpcEn<{ ok: boolean; foto_id: string }>(c, "servidor", "registrar_foto_clienta", {
        ...acceso,
        p_ruta: suya,
        p_sha256: rev.ok ? rev.sha256 : "",
      });
      expect(reg.data?.ok).toBe(true);
      const fila = await c.query<{ sha256: string; tamano_bytes: number }>(
        "select sha256, tamano_bytes from public.mensajes_fotos where id = $1",
        [reg.data!.foto_id],
      );
      // `tamano_bytes` es int (diseño 6.1): pg lo regresa como número.
      expect(fila.rows[0]).toEqual({ sha256: sha(bytes), tamano_bytes: bytes.length });
    });
  });
});
```

- [ ] **Step 2: Correrlas y verlas fallar**

Run: `npx vitest run --project unit tests/unit/reducir-foto.test.ts`
Expected: FAIL al cargar, con `Failed to resolve import "@/lib/archivos/reducir-foto"`.

Run: `npx supabase status && npx vitest run --project integracion tests/integracion/chat-fotos.test.ts`
Expected: FAIL al cargar, con `Failed to resolve import "@/lib/chat/fotos-servidor"`.

- [ ] **Step 3: El código mínimo**

Crear `saskesita/src/lib/archivos/reducir-foto.ts`:

```ts
/**
 * Reducir fotos en el navegador (diseño 8). Sale de `SubirComprobante.tsx`, que la importa de aquí.
 * - Sin opciones (el comprobante): como siempre. Reduce si pasa de 2000 px, en su mismo tipo, y se queda
 *   con la más chica; si el navegador no puede leerla, la deja igual.
 * - Con `{ siempre: true }` (el chat): siempre la vuelve a dibujar, con lado máximo de 2000 px, sobre fondo
 *   blanco, y la guarda en JPEG 0.85. Al volver a dibujarla pierde sus metadatos (EXIF y GPS). `null` si el
 *   navegador no la puede abrir (HEIC) o codificar en JPEG.
 */
export const LADO_MAXIMO = 2000;

/** El comprobante, como hoy: reduce si pasa de 2000 px y se queda con la más chica; si no puede leerla, la deja igual. */
export function reducir(archivo: File): Promise<Blob>;
/** El chat: siempre la vuelve a dibujar (lado máximo 2000 px) y la guarda en JPEG 0.85, sin metadatos. */
export function reducir(archivo: File, opciones: { siempre: true }): Promise<Blob | null>;
export async function reducir(archivo: File, opciones?: { siempre: true }): Promise<Blob | null> {
  if (opciones?.siempre) return redibujar(archivo);
  if (!archivo.type.startsWith("image/")) return archivo;
  const imagen = await createImageBitmap(archivo).catch(() => null);
  if (!imagen) return archivo;
  const escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.width, imagen.height));
  if (escala === 1) return archivo;
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.round(imagen.width * escala);
  lienzo.height = Math.round(imagen.height * escala);
  lienzo.getContext("2d")?.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
  // Si el navegador no codifica ese tipo (p. ej. WEBP en Safari), toBlob da PNG.
  const reducido = await new Promise<Blob | null>((r) => lienzo.toBlob(r, archivo.type, 0.85));
  return reducido && reducido.size < archivo.size ? reducido : archivo;
}

async function redibujar(archivo: File): Promise<Blob | null> {
  const imagen = await createImageBitmap(archivo, { imageOrientation: "from-image" }).catch(() => null);
  if (!imagen) return null;
  const escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.width, imagen.height));
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.max(1, Math.round(imagen.width * escala));
  lienzo.height = Math.max(1, Math.round(imagen.height * escala));
  const pincel = lienzo.getContext("2d");
  if (!pincel) {
    imagen.close();
    return null;
  }
  // JPEG no tiene transparencia: sin fondo, lo transparente de un PNG saldría negro.
  pincel.fillStyle = "#ffffff";
  pincel.fillRect(0, 0, lienzo.width, lienzo.height);
  pincel.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
  imagen.close();
  const blob = await new Promise<Blob | null>((r) => lienzo.toBlob(r, "image/jpeg", 0.85));
  return blob && blob.type === "image/jpeg" ? blob : null;
}
```

En `saskesita/src/components/pedido/SubirComprobante.tsx`, antes de la línea `import { confirmarSubidaAction, prepararSubidaAction } from "@/lib/datos/acciones-mi-pedido";`, agregar:

```ts
import { reducir } from "@/lib/archivos/reducir-foto";
```

y borrar estas líneas (de `:20` a `:36`, con la línea en blanco de `:37`), sin tocar `const ACEPTA = …` de arriba ni `type Fase = …` de abajo:

```ts
const LADO_MAXIMO = 2000;

/** Reduce una foto grande; si el navegador no puede leerla, la deja igual. */
async function reducir(archivo: File): Promise<Blob> {
  if (!archivo.type.startsWith("image/")) return archivo;
  const imagen = await createImageBitmap(archivo).catch(() => null);
  if (!imagen) return archivo;
  const escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.width, imagen.height));
  if (escala === 1) return archivo;
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.round(imagen.width * escala);
  lienzo.height = Math.round(imagen.height * escala);
  lienzo.getContext("2d")?.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
  // Si el navegador no codifica ese tipo (p. ej. WEBP en Safari), toBlob da PNG.
  const reducido = await new Promise<Blob | null>((r) => lienzo.toBlob(r, archivo.type, 0.85));
  return reducido && reducido.size < archivo.size ? reducido : archivo;
}

```

Agregar al final de `saskesita/src/lib/archivos/firma-archivo.ts`:

```ts

/** Lo que acepta una foto del chat: las imágenes del comprobante, sin PDF (diseño 8). */
export type MimeFotoChat = Exclude<MimeComprobante, "application/pdf">;

export function esMimeFotoChat(m: string): m is MimeFotoChat {
  return m !== "application/pdf" && esMimeComprobante(m);
}
```

Crear `saskesita/src/lib/chat/fotos-servidor.ts`:

```ts
import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  MIME_POR_EXTENSION,
  TAMANO_MAXIMO,
  esMimeFotoChat,
  firmaCoincide,
  type MimeFotoChat,
} from "@/lib/archivos/firma-archivo";
import { RUTA_FOTO } from "@/lib/chat/reglas";

export type FotoRevisada = { ok: true; sha256: string; mime: MimeFotoChat; tamano: number } | { ok: false };

/**
 * Baja `ruta` del depósito `mensajes` con el service role y revisa el tamaño (1 a TAMANO_MAXIMO), el tipo
 * (el de la extensión, con MIME_POR_EXTENSION) y la firma de los bytes (firmaCoincide). Si no pasa, borra el
 * archivo y regresa { ok: false }. Si pasa, regresa su sha256 en hexadecimal.
 * Una ruta sin la forma de RUTA_FOTO no toca el depósito.
 */
export async function revisarFotoSubida(admin: SupabaseClient, ruta: string): Promise<FotoRevisada> {
  const m = RUTA_FOTO.exec(ruta);
  const mime = m ? MIME_POR_EXTENSION[m[1]] : undefined;
  if (!mime || !esMimeFotoChat(mime)) return { ok: false };
  const deposito = admin.storage.from("mensajes");
  const { data: blob, error } = await deposito.download(ruta);
  const bytes = blob && !error ? new Uint8Array(await blob.arrayBuffer()) : null;
  const tipoGuardado = blob ? blob.type.split(";")[0].trim() : "";
  if (
    !bytes ||
    bytes.length === 0 ||
    bytes.length > TAMANO_MAXIMO ||
    (tipoGuardado !== "" && tipoGuardado !== mime) ||
    !firmaCoincide(bytes, mime)
  ) {
    // Solo ese objeto: la ruta ya pasó RUTA_FOTO.
    await deposito.remove([ruta]);
    return { ok: false };
  }
  return { ok: true, sha256: createHash("sha256").update(bytes).digest("hex"), mime, tamano: bytes.length };
}
```

- [ ] **Step 4: Correrlas y verlas pasar**

Run: `npx vitest run --project unit tests/unit/reducir-foto.test.ts`
Expected: PASS, 12 pruebas.

Run: `npx supabase status && npx vitest run --project integracion tests/integracion/chat-fotos.test.ts`
Expected: PASS, 7 pruebas.

Run: `npx tsc --noEmit && npx eslint src/lib/archivos/reducir-foto.ts src/lib/archivos/firma-archivo.ts src/lib/chat/fotos-servidor.ts src/components/pedido/SubirComprobante.tsx tests/unit/reducir-foto.test.ts tests/integracion/chat-fotos.test.ts`
Expected: sin errores.

- [ ] **Step 5: Commit**

```bash
git add saskesita/src/lib/archivos/reducir-foto.ts saskesita/src/lib/archivos/firma-archivo.ts saskesita/src/lib/chat/fotos-servidor.ts saskesita/src/components/pedido/SubirComprobante.tsx saskesita/tests/unit/reducir-foto.test.ts saskesita/tests/integracion/chat-fotos.test.ts
git commit -m "$(cat <<'MSG'
feat(chat): reducir fotos en el navegador y revisarlas en el servidor

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 3: `acciones-chat.ts` y `leerChatClienta`

**Files:**
- Create: `saskesita/src/lib/datos/acciones-chat.ts`
- Create: `saskesita/src/lib/chat/leer.ts`
- Create: `saskesita/tests/contract/acciones-chat.test.ts`

**Interfaces:**
- Consumes: `ResultadoChat`, `PaginaClienta` y `ChatDeMiPedido` (5.8, P1·T2); `MAX_FOTOS_MENSAJE`, `RUTA_FOTO`, `UUID` y `normalizarTextoChat` (5.8); `esMimeFotoChat` y `TAMANO_MAXIMO` (T2); `revisarFotoSubida` (T2); las funciones 8 a 12 de 5.2 y 5.3; `leerTokenPedido` (`src/lib/acceso/cookie.ts`), `obtenerUsuario` (`src/lib/auth/session.ts:12`), `exigirMismoOrigen`, `limitePorIp` (`src/lib/seguridad/rate-limit.ts:85`), `crearClienteAdmin`, `capturarError` (`src/lib/observabilidad.ts:27`), `codigoDe` y `mensajeDeError` (`src/lib/errores/codigos.ts:253`, `:258`).
- Produces: `leerMensajesAction`, `enviarMensajeAction`, `prepararFotoAction`, `confirmarFotoAction` y `marcarLeidaAction` (5.8); `leerChatClienta` (5.8).

`marcarLeidaAction` regresa `Promise<ResultadoChat>`, la firma literal del contrato (5.8). Con el `T` por omisión de `tipos.ts` (`object`), `{ ok: true }` se asigna a `ResultadoChat` sin conversión, así que su `return` es `return { ok: true };` (Notas para quien ejecuta, punto 1).

- [ ] **Step 1: La prueba que falla**

Crear `saskesita/tests/contract/acciones-chat.test.ts`:

```ts
/**
 * Contrato de las acciones del chat de la clienta y de leerChatClienta (diseño 7.4, 10 y 15.1; contrato 5.8).
 * Sin base: la RPC, el depósito, la sesión, la cookie y la revisión de la foto son dobles.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  createSignedUploadUrl: vi.fn(),
  limitePorIp: vi.fn(),
  exigirMismoOrigen: vi.fn(),
  capturarError: vi.fn(),
  obtenerUsuario: vi.fn(),
  leerTokenPedido: vi.fn(),
  revisarFotoSubida: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  crearClienteAdmin: () => ({ rpc: m.rpc, storage: { from: m.from } }),
}));
vi.mock("@/lib/seguridad/origen", () => ({ exigirMismoOrigen: m.exigirMismoOrigen }));
vi.mock("@/lib/seguridad/rate-limit", () => ({ limitePorIp: m.limitePorIp }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: m.capturarError }));
vi.mock("@/lib/auth/session", () => ({ obtenerUsuario: m.obtenerUsuario }));
vi.mock("@/lib/acceso/cookie", () => ({ leerTokenPedido: m.leerTokenPedido }));
vi.mock("@/lib/chat/fotos-servidor", () => ({ revisarFotoSubida: m.revisarFotoSubida }));

import { leerChatClienta } from "@/lib/chat/leer";
import {
  confirmarFotoAction,
  enviarMensajeAction,
  leerMensajesAction,
  marcarLeidaAction,
  prepararFotoAction,
} from "@/lib/datos/acciones-chat";
import { mensajeDeError } from "@/lib/errores/codigos";

const NUM = "SK-01023";
const ACCESO = { p_numero: NUM, p_token: "skp_abc", p_auth_uid: null };
const FOTO = "3f2a1c4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b";
const CONV = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const RUTA = `${CONV}/${FOTO}.jpg`;
const PAGINA = {
  conversacion: { id: CONV, estado: "abierta", sin_leer: 1, fotos_usadas: 2, clienta_escribio: true },
  mensajes: [
    { id: 7, autor: "tienda", firma: "Saskesita", texto: "Hola", creado_en: "2026-12-28T18:00:00Z", pedido_numero: null, fotos: [] },
  ],
  hay_anteriores: false,
};
const fallo = (codigo: string) => ({ ok: false, codigo, error: mensajeDeError(codigo) });
const DESCONOCIDO = { ok: false, codigo: "ERROR_DESCONOCIDO", error: mensajeDeError(null) };

/** Las cinco, con argumentos válidos, para las pruebas que valen para todas. */
const cinco = () => [
  () => leerMensajesAction({ numero: NUM }),
  () => enviarMensajeAction({ numero: NUM, pedido: null, texto: "Hola", fotos: [], vistoHasta: 0 }),
  () => prepararFotoAction({ numero: NUM, mime: "image/jpeg", tamano: 1000 }),
  () => confirmarFotoAction({ numero: NUM, ruta: RUTA }),
  () => marcarLeidaAction({ numero: NUM, hastaId: 7 }),
];

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  m.limitePorIp.mockResolvedValue(true);
  m.exigirMismoOrigen.mockResolvedValue(undefined);
  m.obtenerUsuario.mockResolvedValue(null);
  m.leerTokenPedido.mockResolvedValue("skp_abc");
  m.from.mockReturnValue({ createSignedUploadUrl: m.createSignedUploadUrl });
  m.rpc.mockResolvedValue({ data: { ok: true }, error: null });
});

describe("acciones-chat: origen, límites y acceso", () => {
  it("las cinco revisan el origen primero y su error no se atrapa", async () => {
    m.exigirMismoOrigen.mockRejectedValue(new Error("ORIGEN_INVALIDO"));
    for (const llamar of cinco()) await expect(llamar()).rejects.toThrow("ORIGEN_INVALIDO");
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.limitePorIp).not.toHaveBeenCalled();
  });

  it("enviar: límite chat 40 en 600 s, falla cerrado con CHAT_ESPERA", async () => {
    m.limitePorIp.mockResolvedValue(false);
    expect(await enviarMensajeAction({ numero: NUM, pedido: null, texto: "Hola", fotos: [], vistoHasta: 0 })).toEqual(
      fallo("CHAT_ESPERA"),
    );
    expect(m.limitePorIp).toHaveBeenCalledWith("chat", 40, 600);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("preparar foto: límite chat_foto 30 en 600 s, falla cerrado con DEMASIADOS_INTENTOS", async () => {
    m.limitePorIp.mockResolvedValue(false);
    expect(await prepararFotoAction({ numero: NUM, mime: "image/jpeg", tamano: 1000 })).toEqual(
      fallo("DEMASIADOS_INTENTOS"),
    );
    expect(m.limitePorIp).toHaveBeenCalledWith("chat_foto", 30, 600);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("leer, confirmar y marcar no llevan límite (diseño 10)", async () => {
    m.revisarFotoSubida.mockResolvedValue({ ok: true, sha256: "a".repeat(64), mime: "image/jpeg", tamano: 10 });
    await leerMensajesAction({ numero: NUM });
    await confirmarFotoAction({ numero: NUM, ruta: RUTA });
    await marcarLeidaAction({ numero: NUM, hastaId: 7 });
    expect(m.limitePorIp).not.toHaveBeenCalled();
  });

  it("con número: el token de la cookie de ese pedido", async () => {
    m.rpc.mockResolvedValue({ data: { ok: true, ...PAGINA }, error: null });
    await leerMensajesAction({ numero: NUM });
    expect(m.leerTokenPedido).toHaveBeenCalledWith(NUM);
    expect(m.rpc).toHaveBeenCalledWith("mensajes_clienta", ACCESO);
  });

  it("sin número y sin sesión: SIN_ACCESO sin llamar a la base ni a la cookie", async () => {
    expect(await leerMensajesAction({ numero: null })).toEqual(fallo("SIN_ACCESO"));
    expect(await enviarMensajeAction({ numero: null, pedido: null, texto: "Hola", fotos: [], vistoHasta: 0 })).toEqual(
      fallo("SIN_ACCESO"),
    );
    expect(await prepararFotoAction({ numero: null, mime: "image/jpeg", tamano: 10 })).toEqual(fallo("SIN_ACCESO"));
    expect(await confirmarFotoAction({ numero: null, ruta: RUTA })).toEqual(fallo("SIN_ACCESO"));
    expect(await marcarLeidaAction({ numero: null, hastaId: 1 })).toEqual(fallo("SIN_ACCESO"));
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.leerTokenPedido).not.toHaveBeenCalled();
  });

  it("sin número y con sesión: el uid, sin token", async () => {
    m.obtenerUsuario.mockResolvedValue({ id: "uid-1" });
    m.rpc.mockResolvedValue({ data: { ok: true, ...PAGINA }, error: null });
    await leerMensajesAction({ numero: null });
    expect(m.rpc).toHaveBeenCalledWith("mensajes_clienta", { p_numero: null, p_token: null, p_auth_uid: "uid-1" });
    expect(m.leerTokenPedido).not.toHaveBeenCalled();
  });
});

describe("acciones-chat: argumentos de cada RPC", () => {
  it("leer: la página sin `ok`; desdeId y antesId solo si son enteros > 0", async () => {
    m.rpc.mockResolvedValue({ data: { ok: true, ...PAGINA }, error: null });
    expect(await leerMensajesAction({ numero: NUM })).toEqual({ ok: true, pagina: PAGINA });
    await leerMensajesAction({ numero: NUM, desdeId: 7 });
    expect(m.rpc).toHaveBeenLastCalledWith("mensajes_clienta", { ...ACCESO, p_desde_id: 7 });
    await leerMensajesAction({ numero: NUM, antesId: 3 });
    expect(m.rpc).toHaveBeenLastCalledWith("mensajes_clienta", { ...ACCESO, p_antes_id: 3 });
    for (const malo of [0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 2]) {
      await leerMensajesAction({ numero: NUM, desdeId: malo, antesId: malo });
      expect(m.rpc).toHaveBeenLastCalledWith("mensajes_clienta", ACCESO);
    }
  });

  it("enviar: el texto normalizado, el pedido, las fotos y lo visto", async () => {
    m.rpc.mockResolvedValue({ data: { ok: true, mensaje_id: 42 }, error: null });
    expect(
      await enviarMensajeAction({
        numero: NUM,
        pedido: NUM,
        texto: "  hola\r\nmundo ​",
        fotos: [FOTO],
        vistoHasta: 7,
      }),
    ).toEqual({ ok: true, mensajeId: 42 });
    expect(m.rpc).toHaveBeenCalledWith("enviar_mensaje_clienta", {
      ...ACCESO,
      p_pedido_numero: NUM,
      p_texto: "hola\nmundo",
      p_fotos: [FOTO],
      p_visto_hasta: 7,
    });
  });

  it("enviar: el vacío no se rechaza aquí (lo decide la base) y lo visto inválido vale 0", async () => {
    m.rpc.mockResolvedValue({ data: { ok: true, mensaje_id: 43 }, error: null });
    await enviarMensajeAction({ numero: NUM, pedido: null, texto: "   ", fotos: [FOTO], vistoHasta: -3 });
    expect(m.rpc).toHaveBeenCalledWith("enviar_mensaje_clienta", {
      ...ACCESO,
      p_pedido_numero: null,
      p_texto: "",
      p_fotos: [FOTO],
      p_visto_hasta: 0,
    });
  });

  it("enviar: más de 3 fotos, CHAT_FOTOS_MAXIMO; una foto sin forma de uuid, CHAT_FOTO_VENCIDA; sin base", async () => {
    const base = { numero: NUM, pedido: null, texto: "Hola", vistoHasta: 0 };
    expect(await enviarMensajeAction({ ...base, fotos: [FOTO, FOTO, FOTO, FOTO] })).toEqual(fallo("CHAT_FOTOS_MAXIMO"));
    expect(await enviarMensajeAction({ ...base, fotos: [FOTO, "no-es-uuid"] })).toEqual(fallo("CHAT_FOTO_VENCIDA"));
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("preparar foto: tipo o tamaño fuera de regla, CHAT_FOTO_INVALIDA sin base", async () => {
    for (const [mime, tamano] of [
      ["application/pdf", 10],
      ["image/heic", 10],
      ["image/jpeg", 0],
      ["image/jpeg", 1.5],
      ["image/jpeg", 5 * 1024 * 1024 + 1],
    ] as const) {
      expect(await prepararFotoAction({ numero: NUM, mime, tamano })).toEqual(fallo("CHAT_FOTO_INVALIDA"));
    }
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("preparar foto: firma la ruta que regresa la base, sin armarla", async () => {
    m.rpc.mockResolvedValue({ data: { ok: true, ruta: RUTA }, error: null });
    m.createSignedUploadUrl.mockResolvedValue({ data: { token: "tok-1", signedUrl: "x", path: RUTA }, error: null });
    expect(await prepararFotoAction({ numero: NUM, mime: "image/jpeg", tamano: 12345 })).toEqual({
      ok: true,
      ruta: RUTA,
      token: "tok-1",
    });
    expect(m.rpc).toHaveBeenCalledWith("autorizar_foto_clienta", { ...ACCESO, p_mime: "image/jpeg", p_tamano: 12345 });
    expect(m.from).toHaveBeenCalledWith("mensajes");
    expect(m.createSignedUploadUrl).toHaveBeenCalledWith(RUTA, { upsert: false });
  });

  it("preparar foto: si la firma falla, Sentry chat.foto.firma y ERROR_DESCONOCIDO", async () => {
    m.rpc.mockResolvedValue({ data: { ok: true, ruta: RUTA }, error: null });
    m.createSignedUploadUrl.mockResolvedValue({ data: null, error: new Error("storage caído") });
    expect(await prepararFotoAction({ numero: NUM, mime: "image/png", tamano: 10 })).toEqual(DESCONOCIDO);
    expect(m.capturarError).toHaveBeenCalledWith("chat.foto.firma", expect.any(Error), {});
  });

  it("confirmar foto: ruta sin forma, CHAT_FOTO_VENCIDA sin revisar ni llamar a la base", async () => {
    for (const ruta of ["../x.jpg", `${CONV}/${FOTO}.pdf`, ""]) {
      expect(await confirmarFotoAction({ numero: NUM, ruta })).toEqual(fallo("CHAT_FOTO_VENCIDA"));
    }
    expect(m.revisarFotoSubida).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("confirmar foto: revisa primero; si no pasa, CHAT_FOTO_INVALIDA sin registrar", async () => {
    m.revisarFotoSubida.mockResolvedValue({ ok: false });
    expect(await confirmarFotoAction({ numero: NUM, ruta: RUTA })).toEqual(fallo("CHAT_FOTO_INVALIDA"));
    expect(m.revisarFotoSubida).toHaveBeenCalledWith(expect.objectContaining({ rpc: m.rpc }), RUTA);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("confirmar foto: registra con el sha256 de la revisión", async () => {
    const sha = "b".repeat(64);
    m.revisarFotoSubida.mockResolvedValue({ ok: true, sha256: sha, mime: "image/jpeg", tamano: 99 });
    m.rpc.mockResolvedValue({ data: { ok: true, foto_id: FOTO }, error: null });
    expect(await confirmarFotoAction({ numero: NUM, ruta: RUTA })).toEqual({ ok: true, fotoId: FOTO });
    expect(m.rpc).toHaveBeenCalledWith("registrar_foto_clienta", { ...ACCESO, p_ruta: RUTA, p_sha256: sha });
  });

  it("marcar leída: hasta el id; un id inválido vale 0", async () => {
    expect(await marcarLeidaAction({ numero: NUM, hastaId: 7 })).toEqual({ ok: true });
    expect(m.rpc).toHaveBeenLastCalledWith("marcar_leida_clienta", { ...ACCESO, p_hasta_id: 7 });
    await marcarLeidaAction({ numero: NUM, hastaId: -1 });
    expect(m.rpc).toHaveBeenLastCalledWith("marcar_leida_clienta", { ...ACCESO, p_hasta_id: 0 });
  });
});

describe("acciones-chat: errores", () => {
  it("un { ok: false, error } de la base pasa con su código y su texto, sin Sentry", async () => {
    m.rpc.mockResolvedValue({ data: { ok: false, error: "CHAT_NO_DISPONIBLE" }, error: null });
    for (const llamar of [cinco()[0], cinco()[1], cinco()[2], cinco()[4]]) {
      expect(await llamar()).toEqual(fallo("CHAT_NO_DISPONIBLE"));
    }
    expect(m.capturarError).not.toHaveBeenCalled();
  });

  it("un error de PostgREST con código conocido se lee con codigoDe, sin Sentry", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "P0001: CHAT_FOTO_VENCIDA" } });
    expect(await enviarMensajeAction({ numero: NUM, pedido: null, texto: "Hola", fotos: [FOTO], vistoHasta: 0 })).toEqual(
      fallo("CHAT_FOTO_VENCIDA"),
    );
    expect(m.capturarError).not.toHaveBeenCalled();
  });

  it("sin código conocido: Sentry chat.<acción> y ERROR_DESCONOCIDO", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "connection reset" } });
    expect(await enviarMensajeAction({ numero: NUM, pedido: null, texto: "Hola", fotos: [], vistoHasta: 0 })).toEqual(
      DESCONOCIDO,
    );
    expect(m.capturarError).toHaveBeenCalledWith("chat.enviarMensajeAction", { message: "connection reset" }, {});
  });

  it("sin caché ni avisos: ni updateTag, ni revalidateTag, ni after (G16)", () => {
    const fuente = readFileSync(join(process.cwd(), "src/lib/datos/acciones-chat.ts"), "utf8");
    for (const prohibido of ["updateTag", "revalidateTag", "after(", "next/cache"]) {
      expect(fuente).not.toContain(prohibido);
    }
  });
});

describe("leerChatClienta", () => {
  it("con número: los 50 más nuevos, sin p_desde_id ni p_antes_id", async () => {
    m.rpc.mockResolvedValue({ data: { ok: true, ...PAGINA }, error: null });
    expect(await leerChatClienta(NUM)).toEqual(PAGINA);
    expect(m.rpc).toHaveBeenCalledWith("mensajes_clienta", ACCESO);
  });

  it("CHAT_EN_TU_CUENTA da { enCuenta: true }", async () => {
    m.rpc.mockResolvedValue({ data: { ok: false, error: "CHAT_EN_TU_CUENTA" }, error: null });
    expect(await leerChatClienta(NUM)).toEqual({ enCuenta: true });
  });

  it("otro error de negocio da null sin Sentry; uno desconocido, null con Sentry", async () => {
    m.rpc.mockResolvedValue({ data: { ok: false, error: "CHAT_NO_DISPONIBLE" }, error: null });
    expect(await leerChatClienta(NUM)).toBeNull();
    m.rpc.mockResolvedValue({ data: { ok: false, error: "SIN_ACCESO" }, error: null });
    expect(await leerChatClienta(NUM)).toBeNull();
    expect(m.capturarError).not.toHaveBeenCalled();
    m.rpc.mockResolvedValue({ data: null, error: { message: "timeout" } });
    expect(await leerChatClienta(NUM)).toBeNull();
    expect(m.capturarError).toHaveBeenCalledWith("chat.leer", { message: "timeout" }, {});
  });

  it("sin número y sin sesión: null sin llamar a la base; con sesión, el uid", async () => {
    expect(await leerChatClienta(null)).toBeNull();
    expect(m.rpc).not.toHaveBeenCalled();
    m.obtenerUsuario.mockResolvedValue({ id: "uid-1" });
    m.rpc.mockResolvedValue({ data: { ok: true, conversacion: null, mensajes: [], hay_anteriores: false }, error: null });
    expect(await leerChatClienta(null)).toEqual({ conversacion: null, mensajes: [], hay_anteriores: false });
    expect(m.rpc).toHaveBeenCalledWith("mensajes_clienta", { p_numero: null, p_token: null, p_auth_uid: "uid-1" });
  });
});
```

- [ ] **Step 2: Correrla y verla fallar**

Run: `npx vitest run --project contract tests/contract/acciones-chat.test.ts`
Expected: FAIL al cargar, con `Failed to resolve import "@/lib/chat/leer"`.

- [ ] **Step 3: El código mínimo**

Crear `saskesita/src/lib/datos/acciones-chat.ts`:

```ts
"use server";

/**
 * Acciones del chat de la clienta (diseño 7.4 y 10; contrato 5.8).
 *
 * Con el service role, como acciones-mi-pedido.ts: las seis funciones de la clienta son de servidor
 * (`_solo_servidor`). El acceso es el token de la cookie `sk_token` de ese pedido (el enlace) o el uid de la
 * sesión (la cuenta); la base lo revisa. Cada acción empieza con `exigirMismoOrigen()`. Los errores vuelven con
 * su código aparte (`ResultadoChat`) para que la vista decida qué pintar. Sin caché ni avisos (G16): los
 * avisos los manda la bandeja a los 15 minutos.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { leerTokenPedido } from "@/lib/acceso/cookie";
import { TAMANO_MAXIMO, esMimeFotoChat } from "@/lib/archivos/firma-archivo";
import { obtenerUsuario } from "@/lib/auth/session";
import { revisarFotoSubida } from "@/lib/chat/fotos-servidor";
import { MAX_FOTOS_MENSAJE, RUTA_FOTO, UUID, normalizarTextoChat } from "@/lib/chat/reglas";
import type { PaginaClienta, ResultadoChat } from "@/lib/chat/tipos";
import { codigoDe, mensajeDeError } from "@/lib/errores/codigos";
import { capturarError } from "@/lib/observabilidad";
import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { limitePorIp } from "@/lib/seguridad/rate-limit";
import { crearClienteAdmin } from "@/lib/supabase/admin";

type Fallo = { ok: false; codigo: string; error: string };
type Acceso = { p_numero: string | null; p_token: string | null; p_auth_uid: string | null };
type Datos = Record<string, unknown>;
type Respuesta = { data: unknown; error: { message: string } | null };

const fallo = (codigo: string): Fallo => ({ ok: false, codigo, error: mensajeDeError(codigo) });

function desconocido(accion: string, e: unknown): Fallo {
  capturarError(`chat.${accion}`, e, {});
  return { ok: false, codigo: "ERROR_DESCONOCIDO", error: mensajeDeError(null) };
}

/** Cliente sin tipos de la BD: las RPC se nombran por texto, literal en cada llamada (G25). */
function admin(): SupabaseClient | null {
  return crearClienteAdmin() as unknown as SupabaseClient | null;
}

/** Regla 4: el token de la cookie de ese pedido y el uid de la sesión. Sin número ni sesión, nulo. */
async function acceso(numero: string | null): Promise<Acceso | null> {
  const [token, usuario] = await Promise.all([numero ? leerTokenPedido(numero) : null, obtenerUsuario()]);
  if (!numero && !usuario) return null;
  return { p_numero: numero, p_token: token, p_auth_uid: usuario?.id ?? null };
}

/** Regla 6: lo que regresa una RPC de la clienta. */
function resolver(accion: string, { data, error }: Respuesta): { ok: true; d: Datos } | Fallo {
  if (error) {
    const codigo = codigoDe(error.message);
    return codigo ? fallo(codigo) : desconocido(accion, error);
  }
  const d = (data ?? {}) as Datos;
  if (d.ok === true) return { ok: true, d };
  if (d.ok === false && typeof d.error === "string" && d.error !== "") return fallo(d.error);
  return desconocido(accion, new Error("respuesta sin ok"));
}

/** Un entero seguro mayor o igual a `minimo`, o nulo. */
function entero(n: unknown, minimo: number): number | null {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= minimo ? n : null;
}

function paginaDe(d: Datos): PaginaClienta {
  return {
    conversacion: (d.conversacion ?? null) as PaginaClienta["conversacion"],
    mensajes: (d.mensajes ?? []) as PaginaClienta["mensajes"],
    hay_anteriores: d.hay_anteriores === true,
  };
}

const SIN_SERVICE_ROLE = new Error("falta SUPABASE_SERVICE_ROLE_KEY");

export async function leerMensajesAction(e: {
  numero: string | null;
  desdeId?: number;
  antesId?: number;
}): Promise<ResultadoChat<{ pagina: PaginaClienta }>> {
  await exigirMismoOrigen();
  const quien = await acceso(e.numero);
  if (!quien) return fallo("SIN_ACCESO");
  const sb = admin();
  if (!sb) return desconocido("leerMensajesAction", SIN_SERVICE_ROLE);
  const desde = entero(e.desdeId, 1);
  const antes = entero(e.antesId, 1);
  const r = resolver(
    "leerMensajesAction",
    await sb.rpc("mensajes_clienta", {
      ...quien,
      ...(desde !== null ? { p_desde_id: desde } : {}),
      ...(antes !== null ? { p_antes_id: antes } : {}),
    }),
  );
  if (!r.ok) return r;
  return { ok: true, pagina: paginaDe(r.d) };
}

export async function enviarMensajeAction(e: {
  numero: string | null;
  pedido: string | null;
  texto: string;
  fotos: string[];
  vistoHasta: number;
}): Promise<ResultadoChat<{ mensajeId: number }>> {
  await exigirMismoOrigen();
  if (!(await limitePorIp("chat", 40, 600))) return fallo("CHAT_ESPERA");
  const fotos: unknown[] = Array.isArray(e.fotos) ? e.fotos : [];
  if (fotos.length > MAX_FOTOS_MENSAJE) return fallo("CHAT_FOTOS_MAXIMO");
  if (!fotos.every((f) => typeof f === "string" && UUID.test(f))) return fallo("CHAT_FOTO_VENCIDA");
  const quien = await acceso(e.numero);
  if (!quien) return fallo("SIN_ACCESO");
  const sb = admin();
  if (!sb) return desconocido("enviarMensajeAction", SIN_SERVICE_ROLE);
  const r = resolver(
    "enviarMensajeAction",
    await sb.rpc("enviar_mensaje_clienta", {
      ...quien,
      p_pedido_numero: typeof e.pedido === "string" ? e.pedido : null,
      p_texto: normalizarTextoChat(typeof e.texto === "string" ? e.texto : ""),
      p_fotos: fotos,
      p_visto_hasta: entero(e.vistoHasta, 0) ?? 0,
    }),
  );
  if (!r.ok) return r;
  return { ok: true, mensajeId: Number(r.d.mensaje_id) };
}

export async function prepararFotoAction(e: {
  numero: string | null;
  mime: string;
  tamano: number;
}): Promise<ResultadoChat<{ ruta: string; token: string }>> {
  await exigirMismoOrigen();
  if (!(await limitePorIp("chat_foto", 30, 600))) return fallo("DEMASIADOS_INTENTOS");
  const tamano = entero(e.tamano, 1);
  if (typeof e.mime !== "string" || !esMimeFotoChat(e.mime) || tamano === null || tamano > TAMANO_MAXIMO) {
    return fallo("CHAT_FOTO_INVALIDA");
  }
  const quien = await acceso(e.numero);
  if (!quien) return fallo("SIN_ACCESO");
  const sb = admin();
  if (!sb) return desconocido("prepararFotoAction", SIN_SERVICE_ROLE);
  const r = resolver(
    "prepararFotoAction",
    await sb.rpc("autorizar_foto_clienta", { ...quien, p_mime: e.mime, p_tamano: tamano }),
  );
  if (!r.ok) return r;
  const ruta = String(r.d.ruta ?? "");
  const { data, error } = await sb.storage.from("mensajes").createSignedUploadUrl(ruta, { upsert: false });
  if (error || !data) return desconocido("foto.firma", error ?? new Error("sin datos"));
  return { ok: true, ruta, token: data.token };
}

export async function confirmarFotoAction(e: {
  numero: string | null;
  ruta: string;
}): Promise<ResultadoChat<{ fotoId: string }>> {
  await exigirMismoOrigen();
  if (typeof e.ruta !== "string" || !RUTA_FOTO.test(e.ruta)) return fallo("CHAT_FOTO_VENCIDA");
  const quien = await acceso(e.numero);
  if (!quien) return fallo("SIN_ACCESO");
  const sb = admin();
  if (!sb) return desconocido("confirmarFotoAction", SIN_SERVICE_ROLE);
  const revisada = await revisarFotoSubida(sb, e.ruta);
  if (!revisada.ok) return fallo("CHAT_FOTO_INVALIDA");
  const r = resolver(
    "confirmarFotoAction",
    await sb.rpc("registrar_foto_clienta", { ...quien, p_ruta: e.ruta, p_sha256: revisada.sha256 }),
  );
  if (!r.ok) return r;
  return { ok: true, fotoId: String(r.d.foto_id) };
}

export async function marcarLeidaAction(e: {
  numero: string | null;
  hastaId: number;
}): Promise<ResultadoChat> {
  await exigirMismoOrigen();
  const quien = await acceso(e.numero);
  if (!quien) return fallo("SIN_ACCESO");
  const sb = admin();
  if (!sb) return desconocido("marcarLeidaAction", SIN_SERVICE_ROLE);
  const r = resolver(
    "marcarLeidaAction",
    await sb.rpc("marcar_leida_clienta", { ...quien, p_hasta_id: entero(e.hastaId, 0) ?? 0 }),
  );
  if (!r.ok) return r;
  // Con el `T` por omisión (`object`), `{ ok: true }` se asigna sin conversión (Notas, 1).
  return { ok: true };
}
```

Crear `saskesita/src/lib/chat/leer.ts`:

```ts
import "server-only";

/**
 * Lecturas del chat en el servidor (contrato 5.8). P3·T3 crea `leerChatClienta`; P4·T2 y P6·T6 agregan
 * las del panel al final.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { leerTokenPedido } from "@/lib/acceso/cookie";
import { obtenerUsuario } from "@/lib/auth/session";
import type { ChatDeMiPedido, PaginaClienta } from "@/lib/chat/tipos";
import { codigoDe } from "@/lib/errores/codigos";
import { capturarError } from "@/lib/observabilidad";
import { crearClienteAdmin } from "@/lib/supabase/admin";

/**
 * Los 50 mensajes más nuevos de la clienta, con el service role y el acceso de la cookie de ese pedido o
 * de la sesión. `CHAT_EN_TU_CUENTA` da `{ enCuenta: true }`; cualquier otro error, `null` (y Sentry si no
 * es de negocio). Sin número y sin sesión, `null` sin llamar a la base.
 */
export async function leerChatClienta(numero: string | null): Promise<ChatDeMiPedido | null> {
  const [token, usuario] = await Promise.all([numero ? leerTokenPedido(numero) : null, obtenerUsuario()]);
  if (!numero && !usuario) return null;
  const sb = crearClienteAdmin() as unknown as SupabaseClient | null;
  if (!sb) {
    capturarError("chat.leer", new Error("falta SUPABASE_SERVICE_ROLE_KEY"), {});
    return null;
  }
  const { data, error } = await sb.rpc("mensajes_clienta", {
    p_numero: numero,
    p_token: token,
    p_auth_uid: usuario?.id ?? null,
  });
  if (error) {
    if (!codigoDe(error.message)) capturarError("chat.leer", error, {});
    return null;
  }
  const d = (data ?? {}) as Record<string, unknown>;
  if (d.ok === true) {
    return {
      conversacion: (d.conversacion ?? null) as PaginaClienta["conversacion"],
      mensajes: (d.mensajes ?? []) as PaginaClienta["mensajes"],
      hay_anteriores: d.hay_anteriores === true,
    };
  }
  if (d.error === "CHAT_EN_TU_CUENTA") return { enCuenta: true };
  if (typeof d.error !== "string" || !codigoDe(d.error)) {
    capturarError("chat.leer", new Error(`mensajes_clienta: ${String(d.error)}`), {});
  }
  return null;
}
```

- [ ] **Step 4: Correrla y verla pasar**

Run: `npx vitest run --project contract tests/contract/acciones-chat.test.ts && npx tsc --noEmit && npx eslint src/lib/datos/acciones-chat.ts src/lib/chat/leer.ts tests/contract/acciones-chat.test.ts`
Expected: PASS, 26 pruebas; `tsc` y `eslint` sin errores.

- [ ] **Step 5: Commit**

```bash
git add saskesita/src/lib/datos/acciones-chat.ts saskesita/src/lib/chat/leer.ts saskesita/tests/contract/acciones-chat.test.ts
git commit -m "$(cat <<'MSG'
feat(chat): acciones de la clienta y leerChatClienta

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 4: Las dos rutas de foto de la clienta, y `rpc-revocadas`

**Files:**
- Create: `saskesita/src/app/(tienda)/pedido/[numero]/mensajes/foto/[id]/route.ts`
- Create: `saskesita/src/app/(tienda)/cuenta/mensajes/foto/[id]/route.ts`
- Create: `saskesita/tests/contract/chat-foto-ruta.test.ts` (un `describe` por ruta; P4·T3 agrega el del panel al final)
- Modify: `saskesita/tests/unit/rpc-revocadas.test.ts`. Ancla: la línea `    expect(importan).toEqual([]);` (`:71`) y el `  });` que la sigue (`:72`), de la prueba `it("nadie importa obtenerPedidoPublico (su RPC la revoca el encendido)", () => {`. La prueba nueva va inmediatamente después de ese `  });` y antes del `});` de cierre del `describe` (`:73`).

**Interfaces:**
- Consumes: `foto_clienta` (5.2, 13; 5.3, 13); `UUID` (5.8); `leerTokenPedido`, `obtenerUsuario`, `crearClienteAdmin` y `capturarError`.
- Produces: las dos rutas de foto de la clienta de 5.9 (las que arma `urlFoto` de `canalClienta`, T5); la prueba de `rpc-revocadas` de 5.12.

- [ ] **Step 1: Las pruebas que fallan**

Crear `saskesita/tests/contract/chat-foto-ruta.test.ts`:

```ts
/**
 * Contrato de las rutas de foto del chat (diseño 7.5; contrato 5.9): 302 a una URL firmada por 120 s,
 * siempre con Cache-Control: no-store, y 404 para todo lo demás. Sin base.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const m = vi.hoisted(() => ({
  admin: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
  createSignedUrl: vi.fn(),
  obtenerUsuario: vi.fn(),
  leerTokenPedido: vi.fn(),
  capturarError: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: m.admin }));
vi.mock("@/lib/auth/session", () => ({ obtenerUsuario: m.obtenerUsuario }));
vi.mock("@/lib/acceso/cookie", () => ({ leerTokenPedido: m.leerTokenPedido }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: m.capturarError }));

import { GET as fotoCuenta } from "@/app/(tienda)/cuenta/mensajes/foto/[id]/route";
import { GET as fotoPedido } from "@/app/(tienda)/pedido/[numero]/mensajes/foto/[id]/route";

const ID = "3f2a1c4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b";
const CONV = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const RUTA = `${CONV}/${ID}.jpg`;
const FIRMADA = `http://127.0.0.1:54331/storage/v1/object/sign/mensajes/${RUTA}?token=t`;
const NUM = "SK-01023";

const pedir = (numero: string, id: string) =>
  fotoPedido(new Request(`http://localhost/pedido/${numero}/mensajes/foto/${id}`), {
    params: Promise.resolve({ numero, id }),
  });
const pedirCuenta = (id: string) =>
  fotoCuenta(new Request(`http://localhost/cuenta/mensajes/foto/${id}`), { params: Promise.resolve({ id }) });

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  m.admin.mockReturnValue({ rpc: m.rpc, storage: { from: m.from } });
  m.from.mockReturnValue({ createSignedUrl: m.createSignedUrl });
  m.rpc.mockResolvedValue({ data: { ok: true, ruta: RUTA }, error: null });
  m.createSignedUrl.mockResolvedValue({ data: { signedUrl: FIRMADA }, error: null });
  m.obtenerUsuario.mockResolvedValue(null);
  m.leerTokenPedido.mockResolvedValue("skp_abc");
});

function esperar404(r: Response) {
  expect(r.status).toBe(404);
  expect(r.headers.get("cache-control")).toBe("no-store");
}

describe("GET /pedido/[numero]/mensajes/foto/[id]", () => {
  it("con acceso: 302 a la URL firmada por 120 s, sin caché", async () => {
    const r = await pedir(NUM, ID);
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe(FIRMADA);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(m.leerTokenPedido).toHaveBeenCalledWith(NUM);
    expect(m.rpc).toHaveBeenCalledWith("foto_clienta", {
      p_numero: NUM,
      p_token: "skp_abc",
      p_auth_uid: null,
      p_foto_id: ID,
    });
    expect(m.from).toHaveBeenCalledWith("mensajes");
    expect(m.createSignedUrl).toHaveBeenCalledWith(RUTA, 120);
  });

  it("con sesión también manda su uid", async () => {
    m.obtenerUsuario.mockResolvedValue({ id: "uid-1" });
    await pedir(NUM, ID);
    expect(m.rpc).toHaveBeenCalledWith("foto_clienta", expect.objectContaining({ p_auth_uid: "uid-1" }));
  });

  it("un id sin forma de uuid: 404 sin llamar a la base", async () => {
    esperar404(await pedir(NUM, "no-es-uuid"));
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("sin acceso (ok falso): 404", async () => {
    m.rpc.mockResolvedValue({ data: { ok: false, error: "SIN_ACCESO" }, error: null });
    esperar404(await pedir(NUM, ID));
    expect(m.createSignedUrl).not.toHaveBeenCalled();
  });

  it("error de la base: 404 y Sentry", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "timeout" } });
    esperar404(await pedir(NUM, ID));
    expect(m.capturarError).toHaveBeenCalledWith("chat.foto.pedido", { message: "timeout" }, {});
  });

  it("la firma falla: 404", async () => {
    m.createSignedUrl.mockResolvedValue({ data: null, error: { message: "x" } });
    esperar404(await pedir(NUM, ID));
  });

  it("sin service role: 404", async () => {
    m.admin.mockReturnValue(null);
    esperar404(await pedir(NUM, ID));
  });
});

describe("GET /cuenta/mensajes/foto/[id]", () => {
  it("sin sesión: 404 sin llamar a la base", async () => {
    esperar404(await pedirCuenta(ID));
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("con sesión: foto_clienta sin número ni token, y 302 sin caché", async () => {
    m.obtenerUsuario.mockResolvedValue({ id: "uid-1" });
    const r = await pedirCuenta(ID);
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe(FIRMADA);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(m.rpc).toHaveBeenCalledWith("foto_clienta", {
      p_numero: null,
      p_token: null,
      p_auth_uid: "uid-1",
      p_foto_id: ID,
    });
    expect(m.leerTokenPedido).not.toHaveBeenCalled();
    expect(m.createSignedUrl).toHaveBeenCalledWith(RUTA, 120);
  });

  it("un id sin forma de uuid, sin acceso o sin firma: 404", async () => {
    m.obtenerUsuario.mockResolvedValue({ id: "uid-1" });
    esperar404(await pedirCuenta("../x"));
    m.rpc.mockResolvedValue({ data: { ok: false, error: "SIN_ACCESO" }, error: null });
    esperar404(await pedirCuenta(ID));
    m.rpc.mockResolvedValue({ data: { ok: true, ruta: RUTA }, error: null });
    m.createSignedUrl.mockResolvedValue({ data: null, error: { message: "x" } });
    esperar404(await pedirCuenta(ID));
  });
});
```

En `saskesita/tests/unit/rpc-revocadas.test.ts`, inmediatamente después del `  });` que cierra `it("nadie importa obtenerPedidoPublico (su RPC la revoca el encendido)", () => {` y antes del `});` final, agregar:

```ts

  it("las seis funciones de la clienta del chat solo las llaman los archivos del chat con service role (G24)", () => {
    const acciones = join("lib", "datos", "acciones-chat.ts");
    expect(llamadas("mensajes_clienta").sort()).toEqual([join("lib", "chat", "leer.ts"), acciones].sort());
    for (const nombre of [
      "enviar_mensaje_clienta",
      "autorizar_foto_clienta",
      "registrar_foto_clienta",
      "marcar_leida_clienta",
    ]) {
      expect(llamadas(nombre)).toEqual([acciones]);
    }
    expect(llamadas("foto_clienta").sort()).toEqual(
      [
        join("app", "(tienda)", "cuenta", "mensajes", "foto", "[id]", "route.ts"),
        join("app", "(tienda)", "pedido", "[numero]", "mensajes", "foto", "[id]", "route.ts"),
      ].sort(),
    );
  });
```

- [ ] **Step 2: Correrlas y verlas fallar**

Run: `npx vitest run --project contract tests/contract/chat-foto-ruta.test.ts`
Expected: FAIL al cargar, con `Failed to resolve import "@/app/(tienda)/cuenta/mensajes/foto/[id]/route"`.

Run: `npx vitest run --project unit tests/unit/rpc-revocadas.test.ts`
Expected: FAIL en la prueba nueva: `expected [] to deeply equal [ 'app/(tienda)/cuenta/mensajes/foto/[id]/route.ts', … ]` (las rutas todavía no existen). Las de antes siguen en verde.

- [ ] **Step 3: El código mínimo**

Crear `saskesita/src/app/(tienda)/pedido/[numero]/mensajes/foto/[id]/route.ts`:

```ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { leerTokenPedido } from "@/lib/acceso/cookie";
import { obtenerUsuario } from "@/lib/auth/session";
import { UUID } from "@/lib/chat/reglas";
import { capturarError } from "@/lib/observabilidad";
import { crearClienteAdmin } from "@/lib/supabase/admin";

/**
 * Una foto del chat para «Mi pedido» (diseño 7.5; contrato 5.9). La cookie `sk_token` tiene la ruta
 * `/pedido/<numero>`, así que llega aquí. Con el service role, `foto_clienta` revisa el acceso y que la foto
 * sea de su conversación; se firma por 120 s y se responde 302 sin caché. Todo lo demás, 404.
 */
const VIGENCIA_S = 120;
const SIN_CACHE = { "Cache-Control": "no-store" };

function vacia(status: number) {
  return new NextResponse(null, { status, headers: SIN_CACHE });
}

export async function GET(_req: Request, { params }: { params: Promise<{ numero: string; id: string }> }) {
  const { numero, id } = await params;
  if (!UUID.test(id)) return vacia(404);
  const sb = crearClienteAdmin() as unknown as SupabaseClient | null;
  if (!sb) return vacia(404);
  const [token, usuario] = await Promise.all([leerTokenPedido(numero), obtenerUsuario()]);
  const { data, error } = await sb.rpc("foto_clienta", {
    p_numero: numero,
    p_token: token,
    p_auth_uid: usuario?.id ?? null,
    p_foto_id: id,
  });
  if (error) capturarError("chat.foto.pedido", error, {});
  const d = (data ?? {}) as { ok?: boolean; ruta?: unknown };
  if (error || d.ok !== true || typeof d.ruta !== "string") return vacia(404);
  const { data: firma } = await sb.storage.from("mensajes").createSignedUrl(d.ruta, VIGENCIA_S);
  if (!firma?.signedUrl) return vacia(404);
  return NextResponse.redirect(firma.signedUrl, { status: 302, headers: SIN_CACHE });
}
```

Crear `saskesita/src/app/(tienda)/cuenta/mensajes/foto/[id]/route.ts`:

```ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { obtenerUsuario } from "@/lib/auth/session";
import { UUID } from "@/lib/chat/reglas";
import { capturarError } from "@/lib/observabilidad";
import { crearClienteAdmin } from "@/lib/supabase/admin";

/**
 * Una foto del chat para «Mi cuenta → Mensajes» (diseño 7.5; contrato 5.9). Sin sesión, 404 sin llamar a la
 * base. Con sesión, `foto_clienta` sin número ni token; se firma por 120 s y se responde 302 sin caché.
 */
const VIGENCIA_S = 120;
const SIN_CACHE = { "Cache-Control": "no-store" };

function vacia(status: number) {
  return new NextResponse(null, { status, headers: SIN_CACHE });
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return vacia(404);
  const usuario = await obtenerUsuario();
  if (!usuario) return vacia(404);
  const sb = crearClienteAdmin() as unknown as SupabaseClient | null;
  if (!sb) return vacia(404);
  const { data, error } = await sb.rpc("foto_clienta", {
    p_numero: null,
    p_token: null,
    p_auth_uid: usuario.id,
    p_foto_id: id,
  });
  if (error) capturarError("chat.foto.cuenta", error, {});
  const d = (data ?? {}) as { ok?: boolean; ruta?: unknown };
  if (error || d.ok !== true || typeof d.ruta !== "string") return vacia(404);
  const { data: firma } = await sb.storage.from("mensajes").createSignedUrl(d.ruta, VIGENCIA_S);
  if (!firma?.signedUrl) return vacia(404);
  return NextResponse.redirect(firma.signedUrl, { status: 302, headers: SIN_CACHE });
}
```

- [ ] **Step 4: Correrlas y verlas pasar**

Run: `npx vitest run --project contract tests/contract/chat-foto-ruta.test.ts && npx vitest run --project unit tests/unit/rpc-revocadas.test.ts`
Expected: PASS, 10 pruebas de rutas y todas las de `rpc-revocadas` (la nueva incluida).

Run: `npx tsc --noEmit && npx eslint "src/app/(tienda)/pedido/[numero]/mensajes/foto/[id]/route.ts" "src/app/(tienda)/cuenta/mensajes/foto/[id]/route.ts" tests/contract/chat-foto-ruta.test.ts tests/unit/rpc-revocadas.test.ts`
Expected: sin errores.

- [ ] **Step 5: Commit**

```bash
git add "saskesita/src/app/(tienda)/pedido/[numero]/mensajes/foto/[id]/route.ts" "saskesita/src/app/(tienda)/cuenta/mensajes/foto/[id]/route.ts" saskesita/tests/contract/chat-foto-ruta.test.ts saskesita/tests/unit/rpc-revocadas.test.ts
git commit -m "$(cat <<'MSG'
feat(chat): rutas de foto de la clienta y quién llama sus funciones

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 5: Los componentes del chat, completos, y el aviso simplificado

**Files:**
- Create: `saskesita/src/lib/chat/vista.ts` (P4·T4 agrega `vistaDePanel` al final)
- Create: `saskesita/src/lib/chat/canal.ts` (P4·T4 cambia dos líneas y agrega `canalPanel` al final; sus anclas, literales de 5.9, quedan aquí tal cual)
- Create: `saskesita/src/components/chat/Burbuja.tsx`
- Create: `saskesita/src/components/chat/VisorFoto.tsx`
- Create: `saskesita/src/components/chat/CajaMensaje.tsx`
- Create: `saskesita/src/components/chat/Conversacion.tsx`
- Create: `saskesita/tests/unit/chat-vista.test.ts` (P4·T4 agrega su `describe` al final)
- Create: `saskesita/tests/unit/chat-burbuja.test.ts`
- Modify: `saskesita/src/components/legal/AvisoSimplificado.tsx`. Ancla: la línea `    "Usamos tu correo solo para avisarte cuando llegue esta pieza, como explica nuestro",` (`:15`), dentro de `const TEXTOS = {`; la entrada nueva va inmediatamente después, antes de `} as const;` (`:16`).
- Modify: `saskesita/tests/unit/componentes-legales.test.ts`:
  - ancla 1, la línea `    for (const contexto of ["checkout", "comprobante", "clabe", "boletin", "avisame"] as const) {` (`:78`): suma `"mensajes"`;
  - ancla 2, la línea `  it("los demás contextos no cambian (decisión D4)", () => {` (`:132`): la prueba nueva va inmediatamente antes.

**Interfaces:**
- Consumes: `PaginaClienta` (5.8); las cinco acciones de T3; `reducir` y `TAMANO_MAXIMO` (T2); `INTERVALO_MS`, `MAX_TEXTO`, `MAX_FOTOS_MENSAJE`, `MAX_FOTOS_CONVERSACION`, `normalizarTextoChat`, `largoChat` y `puedeEnviar` (5.8, T1); `mensajeDeError`; `formatearInstante` (`src/lib/fechas.ts:16`); `AvisoSimplificado`.
- Produces: `MensajeVista`, `PaginaVista` y `vistaDeClienta` (5.9); `ClaveCanal`, `RespuestaCanal`, `CanalChat`, `canalClienta` y `canalDe` (5.9); `Conversacion` con `PropsConversacion` (5.9); `Burbuja`, `CajaMensaje` (con `FotoCaja`) y `VisorFoto`, cuyas props decide esta tarea y solo usa `Conversacion`; el contexto `mensajes` de `AvisoSimplificado` (diseño 18).

Las props de los tres componentes internos (las decide P3·T5, contrato 5.9):
- `Burbuja({ mensaje: MensajeVista; urlFoto: (fotoId: string) => string; onVerFoto: (fotoId: string) => void })`, un `<li>`.
- `CajaMensaje({ lado: "clienta" | "panel"; texto; onTexto; fotos: FotoCaja[]; onAgregarFotos; onQuitarFoto; pedido: string | null; onPedido; pedidos?; enviando; error: string | null; onEnviar })`.
- `VisorFoto({ src: string; alt: string; alCerrar: () => void })`, un `<dialog>` nativo como `src/components/tienda/ZoomFoto.tsx`.

`Conversacion` pinta `<AvisoSimplificado contexto="mensajes" activo />`: el componente de hoy exige la prop `activo` (`AvisoSimplificado.tsx:45`), y el chat solo existe con la tienda encendida.

- [ ] **Step 1: Las pruebas que fallan**

Crear `saskesita/tests/unit/chat-vista.test.ts`:

```ts
/**
 * `vistaDeClienta` y `canalClienta` (contrato 5.9). P4·T4 agrega al final el `describe` de `vistaDePanel`
 * y `canalPanel`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  leer: vi.fn(),
  enviar: vi.fn(),
  preparar: vi.fn(),
  confirmar: vi.fn(),
  marcar: vi.fn(),
}));
vi.mock("@/lib/datos/acciones-chat", () => ({
  leerMensajesAction: m.leer,
  enviarMensajeAction: m.enviar,
  prepararFotoAction: m.preparar,
  confirmarFotoAction: m.confirmar,
  marcarLeidaAction: m.marcar,
}));

import { canalClienta, canalDe } from "@/lib/chat/canal";
import type { PaginaClienta } from "@/lib/chat/tipos";
import { vistaDeClienta } from "@/lib/chat/vista";

const CONV = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const FOTO = "3f2a1c4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b";
const PAGINA: PaginaClienta = {
  conversacion: { id: CONV, estado: "abierta", sin_leer: 1, fotos_usadas: 4, clienta_escribio: true },
  mensajes: [
    { id: 1, autor: "clienta", firma: null, texto: "Hola", creado_en: "2026-12-28T18:00:00Z", pedido_numero: "SK-01023", fotos: [FOTO] },
    { id: 2, autor: "tienda", firma: "Saskesita", texto: "¡Hola!", creado_en: "2026-12-28T18:05:00Z", pedido_numero: null, fotos: [] },
  ],
  hay_anteriores: true,
};

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
});

describe("vistaDeClienta", () => {
  it("en la cuenta (sin número): «Tú» y «Saskesita», y la etiqueta del pedido enlaza a /cuenta/pedidos", () => {
    expect(vistaDeClienta(PAGINA, null)).toEqual({
      conversacionId: CONV,
      hayAnteriores: true,
      fotosUsadas: 4,
      mensajes: [
        {
          id: 1,
          mio: true,
          firma: "Tú",
          texto: "Hola",
          creadoEn: "2026-12-28T18:00:00Z",
          pedido: { numero: "SK-01023", href: "/cuenta/pedidos/SK-01023" },
          fotos: [FOTO],
        },
        {
          id: 2,
          mio: false,
          firma: "Saskesita",
          texto: "¡Hola!",
          creadoEn: "2026-12-28T18:05:00Z",
          pedido: null,
          fotos: [],
        },
      ],
    });
  });

  it("en el enlace (con número): la etiqueta va sin enlace", () => {
    expect(vistaDeClienta(PAGINA, "SK-01023").mensajes[0].pedido).toEqual({ numero: "SK-01023", href: null });
  });

  it("el número del pedido va codificado en el enlace", () => {
    const p = { ...PAGINA, mensajes: [{ ...PAGINA.mensajes[0], pedido_numero: "SK 1/2" }] };
    expect(vistaDeClienta(p, null).mensajes[0].pedido?.href).toBe("/cuenta/pedidos/SK%201%2F2");
  });

  it("la tienda siempre firma «Saskesita», aunque la base mandara otra cosa", () => {
    const p = { ...PAGINA, mensajes: [{ ...PAGINA.mensajes[1], firma: null }] };
    expect(vistaDeClienta(p, null).mensajes[0].firma).toBe("Saskesita");
  });

  it("sin conversación: sin id, sin mensajes y 0 fotos usadas", () => {
    expect(vistaDeClienta({ conversacion: null, mensajes: [], hay_anteriores: false }, null)).toEqual({
      conversacionId: null,
      mensajes: [],
      hayAnteriores: false,
      fotosUsadas: 0,
    });
  });
});

describe("canalClienta", () => {
  it("urlFoto: la del pedido con número (codificado) y la de la cuenta sin él", () => {
    expect(canalClienta("SK-01023").urlFoto(FOTO)).toBe(`/pedido/SK-01023/mensajes/foto/${FOTO}`);
    expect(canalClienta("SK 1/2").urlFoto(FOTO)).toBe(`/pedido/SK%201%2F2/mensajes/foto/${FOTO}`);
    expect(canalClienta(null).urlFoto(FOTO)).toBe(`/cuenta/mensajes/foto/${FOTO}`);
  });

  it("canalDe con lado clienta es canalClienta con su número", () => {
    expect(canalDe({ lado: "clienta", numero: null }).urlFoto(FOTO)).toBe(`/cuenta/mensajes/foto/${FOTO}`);
  });

  it("leer: llama la acción con su número y convierte con vistaDeClienta", async () => {
    m.leer.mockResolvedValue({ ok: true, pagina: PAGINA });
    expect(await canalClienta("SK-01023").leer({ desdeId: 2 })).toEqual({
      ok: true,
      datos: vistaDeClienta(PAGINA, "SK-01023"),
    });
    expect(m.leer).toHaveBeenCalledWith({ numero: "SK-01023", desdeId: 2 });
  });

  it("enviar, prepararFoto y confirmarFoto pasan sus datos y sus errores", async () => {
    const c = canalClienta(null);
    m.enviar.mockResolvedValue({ ok: true, mensajeId: 9 });
    expect(await c.enviar({ pedido: "SK-01023", texto: "Hola", fotos: [FOTO], vistoHasta: 2 })).toEqual({
      ok: true,
      datos: { mensajeId: 9 },
    });
    expect(m.enviar).toHaveBeenCalledWith({ numero: null, pedido: "SK-01023", texto: "Hola", fotos: [FOTO], vistoHasta: 2 });
    m.preparar.mockResolvedValue({ ok: true, ruta: `${CONV}/${FOTO}.jpg`, token: "t" });
    expect(await c.prepararFoto({ mime: "image/jpeg", tamano: 10 })).toEqual({
      ok: true,
      datos: { ruta: `${CONV}/${FOTO}.jpg`, token: "t" },
    });
    m.confirmar.mockResolvedValue({ ok: false, codigo: "CHAT_FOTO_INVALIDA", error: "x" });
    expect(await c.confirmarFoto(`${CONV}/${FOTO}.jpg`)).toEqual({ ok: false, codigo: "CHAT_FOTO_INVALIDA", error: "x" });
    expect(m.confirmar).toHaveBeenCalledWith({ numero: null, ruta: `${CONV}/${FOTO}.jpg` });
  });

  it("marcarLeida nunca falla a la vista", async () => {
    m.marcar.mockRejectedValue(new Error("red caída"));
    await expect(canalClienta("SK-01023").marcarLeida(2)).resolves.toBeUndefined();
    expect(m.marcar).toHaveBeenCalledWith({ numero: "SK-01023", hastaId: 2 });
  });
});
```

Crear `saskesita/tests/unit/chat-burbuja.test.ts`:

```ts
/**
 * Burbuja, caja y conversación del chat, pintadas en el servidor (diseño 4.3 y 15.1; contrato 5.9).
 * Lo que necesita navegador (subir, leer cada 10 s, el visor) va en las E2E.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/chat/canal", () => ({
  canalDe: () => ({
    leer: vi.fn(),
    enviar: vi.fn(),
    prepararFoto: vi.fn(),
    confirmarFoto: vi.fn(),
    marcarLeida: vi.fn(),
    urlFoto: (id: string) => `/foto/${id}`,
  }),
}));

import { Burbuja } from "@/components/chat/Burbuja";
import { Conversacion } from "@/components/chat/Conversacion";
import type { ClaveCanal } from "@/lib/chat/canal";
import type { PaginaClienta } from "@/lib/chat/tipos";
import { vistaDeClienta, type MensajeVista, type PaginaVista } from "@/lib/chat/vista";

const html = (e: React.ReactElement) => renderToStaticMarkup(e);
const texto = (t: string) => t.replace(/<[^>]+>/g, "");
const F1 = "3f2a1c4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b";
const F2 = "4a5b6c7d-8e9f-4a0b-8c1d-2e3f4a5b6c7d";
const base: MensajeVista = {
  id: 1,
  mio: false,
  firma: "Saskesita",
  texto: "Hola",
  creadoEn: "2026-12-28T18:00:00Z",
  pedido: null,
  fotos: [],
};
const burbuja = (mensaje: MensajeVista) =>
  html(createElement(Burbuja, { mensaje, urlFoto: (id: string) => `/foto/${id}`, onVerFoto: () => undefined }));
const VACIA: PaginaVista = { conversacionId: null, mensajes: [], hayAnteriores: false, fotosUsadas: 0 };
const CLIENTA: ClaveCanal = { lado: "clienta", numero: "SK-01023" };
/** El lado del panel llega con P4·T4 (5.9); aquí se prueba que `Conversacion` ya lo distingue. */
const PANEL = { lado: "panel", conversacionId: "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b" } as unknown as ClaveCanal;

describe("Burbuja", () => {
  it("una dirección web sale como texto, sin <a>", () => {
    const h = burbuja({ ...base, texto: "Mira https://ejemplo.com/pago?x=1 y www.otro.mx" });
    expect(h).not.toContain("<a");
    expect(texto(h)).toContain("https://ejemplo.com/pago?x=1 y www.otro.mx");
  });

  it("el texto conserva sus saltos de línea (whitespace-pre-wrap) y se escapa", () => {
    const h = burbuja({ ...base, texto: "línea 1\nlínea 2 <b>no</b>" });
    expect(h).toContain("whitespace-pre-wrap");
    expect(h).toContain("línea 1\nlínea 2 &lt;b&gt;no&lt;/b&gt;");
  });

  it("ningún archivo de src/components/chat usa dangerouslySetInnerHTML", () => {
    const dir = join(process.cwd(), "src/components/chat");
    const usan = readdirSync(dir).filter((n) => readFileSync(join(dir, n), "utf8").includes("dangerouslySetInnerHTML"));
    expect(usan).toEqual([]);
  });

  it("la clienta ve «Saskesita», nunca el nombre del personal", () => {
    const pagina = {
      conversacion: null,
      mensajes: [
        {
          id: 5,
          autor: "tienda",
          firma: "Saskesita",
          texto: "Ya lo revisamos",
          creado_en: "2026-12-28T18:00:00Z",
          pedido_numero: null,
          fotos: [],
          personal_nombre: "Rosa Pérez",
        },
      ],
      hay_anteriores: false,
    } as unknown as PaginaClienta;
    const h = burbuja(vistaDeClienta(pagina, null).mensajes[0]);
    expect(texto(h)).toContain("Saskesita");
    expect(h).not.toContain("Rosa");
  });

  it("lo suyo dice «Tú» y lleva fecha y hora del Centro en <time>", () => {
    const h = burbuja({ ...base, mio: true, firma: "Tú" });
    expect(texto(h)).toContain("Tú");
    expect(h).toMatch(/<time datetime="2026-12-28T18:00:00Z">/i);
    expect(texto(h)).toContain("12:00");
  });

  it("un mensaje con solo fotos no pinta párrafo vacío y dice «2 fotos» a los lectores de pantalla", () => {
    const h = burbuja({ ...base, texto: "", fotos: [F1, F2] });
    expect(h).not.toContain("whitespace-pre-wrap");
    expect(h).toContain('<span class="sr-only">2 fotos</span>');
    expect(h).toContain(`src="/foto/${F1}"`);
    expect(h).toContain('alt="Foto 1 de 2"');
    expect(burbuja({ ...base, texto: "", fotos: [F1] })).toContain('<span class="sr-only">1 foto</span>');
  });

  it("con texto y fotos no repite el conteo", () => {
    expect(burbuja({ ...base, fotos: [F1] })).not.toContain("sr-only");
  });

  it("«Sobre el pedido»: con href enlaza, sin href es texto", () => {
    const con = burbuja({ ...base, pedido: { numero: "SK-01023", href: "/cuenta/pedidos/SK-01023" } });
    expect(con).toContain('<a href="/cuenta/pedidos/SK-01023"');
    expect(texto(con)).toContain("Sobre el pedido SK-01023");
    const sin = burbuja({ ...base, pedido: { numero: "SK-01023", href: null } });
    expect(sin).not.toContain("<a");
    expect(texto(sin)).toContain("Sobre el pedido SK-01023");
  });
});

describe("Conversacion", () => {
  it("clienta sin mensajes: el texto de bienvenida, el log, la caja, sus dos líneas y el aviso", () => {
    const h = html(createElement(Conversacion, { clave: CLIENTA, inicial: VACIA }));
    const t = texto(h);
    expect(t).toContain("Todavía no hay mensajes. ¿En qué te ayudamos?");
    expect(h).toContain('role="log"');
    expect(h).toContain('aria-live="polite"');
    expect(t).toContain("Tu mensaje");
    expect(t).toContain("0/2,000");
    expect(t).toContain("Agregar fotos");
    expect(t).toContain("Enviar");
    expect(t).toContain(
      "¿Es tu comprobante de pago? Súbelo en «Subir comprobante» de tu pedido. Solo si el sitio ya no te deja, mándanos aquí una captura y lo revisamos.",
    );
    expect(t).toContain("No mandes aquí tu CLABE: tu cuenta para un reembolso va en «Mi pedido», con un código a tu correo.");
    expect(t).toContain(
      "Tus mensajes y fotos solo los ve la tienda; los usamos para atenderte y cada uno se borra 12 meses después de enviarse, como explica nuestro Aviso de privacidad.",
    );
  });

  it("la caja: sin maxLength, fotos jpeg/png/webp múltiples sin capture, y «Enviar» deshabilitado en vacío", () => {
    const h = html(createElement(Conversacion, { clave: CLIENTA, inicial: VACIA }));
    expect(h).not.toMatch(/maxlength/i);
    expect(h).toContain('accept="image/jpeg,image/png,image/webp"');
    expect(h).toContain("multiple");
    expect(h).not.toContain("capture");
    expect(h).toMatch(/<button type="submit"[^>]*disabled=""/);
  });

  it("el borrador empieza la caja y cuenta en el contador", () => {
    const h = html(
      createElement(Conversacion, { clave: CLIENTA, inicial: VACIA, borrador: "Quiero cancelar mi pedido SK-01023." }),
    );
    expect(h).toContain(">Quiero cancelar mi pedido SK-01023.</textarea>");
    expect(texto(h)).toContain("35/2,000");
    expect(h).not.toMatch(/<button type="submit"[^>]*disabled=""/);
  });

  it("cuenta con pedido: el chip «Sobre el pedido SK-01023 · Quitar»", () => {
    const h = html(
      createElement(Conversacion, { clave: { lado: "clienta", numero: null }, inicial: VACIA, pedidoInicial: "SK-01023" }),
    );
    expect(texto(h)).toContain("Sobre el pedido SK-01023 · Quitar");
  });

  it("con mensajes: las burbujas en una lista y «Ver mensajes anteriores» si hay más", () => {
    const inicial: PaginaVista = { ...VACIA, conversacionId: "c", mensajes: [base, { ...base, id: 2 }], hayAnteriores: true };
    const h = html(createElement(Conversacion, { clave: CLIENTA, inicial }));
    expect(h.match(/<li/g)?.length).toBe(2);
    expect(texto(h)).toContain("Ver mensajes anteriores");
    expect(texto(h)).not.toContain("Todavía no hay mensajes");
  });

  it("panel: su texto vacío, sin las líneas de la clienta ni el aviso, con la lista «Sobre el pedido»", () => {
    const h = html(
      createElement(Conversacion, {
        clave: PANEL,
        inicial: VACIA,
        pedidos: [{ valor: "p-1", etiqueta: "SK-01023" }],
        pedidoInicial: "p-1",
      }),
    );
    const t = texto(h);
    expect(t).toContain("Todavía no hay mensajes.");
    expect(t).not.toContain("¿En qué te ayudamos?");
    expect(t).not.toContain("No mandes aquí tu CLABE");
    expect(t).not.toContain("Tus mensajes y fotos");
    expect(h).toContain('<option value="p-1" selected="">SK-01023</option>');
    expect(h).toContain('<option value="">Ninguno</option>');
  });

  it("panel con la tienda apagada: el aviso en lugar de la caja", () => {
    const h = html(createElement(Conversacion, { clave: PANEL, inicial: VACIA, apagada: true }));
    expect(texto(h)).toContain("La tienda está apagada: por ahora no se pueden mandar mensajes.");
    expect(h).not.toContain("<textarea");
  });
});
```

En `saskesita/tests/unit/componentes-legales.test.ts`, cambiar la línea

```ts
    for (const contexto of ["checkout", "comprobante", "clabe", "boletin", "avisame"] as const) {
```

por

```ts
    for (const contexto of ["checkout", "comprobante", "clabe", "boletin", "avisame", "mensajes"] as const) {
```

y, inmediatamente antes de la línea `  it("los demás contextos no cambian (decisión D4)", () => {`, agregar:

```ts
  // Chat (diseño 18): el aviso junto a la caja de mensajes.
  it("mensajes: el texto del diseño 18 con enlace al aviso; apagada, nada", () => {
    const t = html(createElement(AvisoSimplificado, { contexto: "mensajes", activo: true }));
    expect(texto(t)).toBe(
      "Tus mensajes y fotos solo los ve la tienda; los usamos para atenderte y cada uno se borra 12 meses después de enviarse, como explica nuestro Aviso de privacidad.",
    );
    expect(t).toContain('href="/legal/aviso-privacidad"');
    expect(html(createElement(AvisoSimplificado, { contexto: "mensajes", activo: false }))).toBe("");
  });

```

- [ ] **Step 2: Correrlas y verlas fallar**

Run: `npx vitest run --project unit tests/unit/chat-vista.test.ts tests/unit/chat-burbuja.test.ts tests/unit/componentes-legales.test.ts`
Expected: FAIL. `chat-vista` y `chat-burbuja` no cargan (`Failed to resolve import "@/lib/chat/canal"` y `"@/components/chat/Burbuja"`); en `componentes-legales`, el contexto `mensajes` pinta `""` (`TEXTOS.mensajes` no existe).

- [ ] **Step 3: El código mínimo**

En `saskesita/src/components/legal/AvisoSimplificado.tsx`, inmediatamente después de la línea `    "Usamos tu correo solo para avisarte cuando llegue esta pieza, como explica nuestro",`, agregar:

```ts
  mensajes:
    "Tus mensajes y fotos solo los ve la tienda; los usamos para atenderte y cada uno se borra 12 meses después de enviarse, como explica nuestro",
```

Crear `saskesita/src/lib/chat/vista.ts`:

```ts
/**
 * Lo que pinta `Conversacion`, del lado de quien mira (contrato 5.9). Puro: lo usan el servidor (la primera
 * página) y el navegador (`canal.ts`). P4·T4 agrega `vistaDePanel` al final.
 */
import type { PaginaClienta } from "@/lib/chat/tipos";

export interface MensajeVista {
  id: number;
  /** Del lado de quien mira: la clienta en la tienda web, la tienda en el panel. */
  mio: boolean;
  firma: string;
  texto: string;
  creadoEn: string;
  /** «Sobre el pedido SK-01023»; `href` nulo donde no se enlaza. */
  pedido: { numero: string; href: string | null } | null;
  fotos: string[];
}
export interface PaginaVista {
  conversacionId: string | null;
  mensajes: MensajeVista[];
  hayAnteriores: boolean;
  fotosUsadas: number;
}

/** `numero`: el del enlace; nulo en «Mi cuenta → Mensajes». La tienda firma siempre «Saskesita» (diseño 4.3). */
export function vistaDeClienta(p: PaginaClienta, numero: string | null): PaginaVista {
  return {
    conversacionId: p.conversacion?.id ?? null,
    mensajes: p.mensajes.map((m) => ({
      id: m.id,
      mio: m.autor === "clienta",
      firma: m.autor === "clienta" ? "Tú" : "Saskesita",
      texto: m.texto,
      creadoEn: m.creado_en,
      pedido: m.pedido_numero
        ? {
            numero: m.pedido_numero,
            href: numero === null ? `/cuenta/pedidos/${encodeURIComponent(m.pedido_numero)}` : null,
          }
        : null,
      fotos: m.fotos,
    })),
    hayAnteriores: p.hay_anteriores,
    fotosUsadas: p.conversacion?.fotos_usadas ?? 0,
  };
}
```

Crear `saskesita/src/lib/chat/canal.ts`:

```ts
/**
 * El canal de `Conversacion` (contrato 5.9): envuelve las acciones del lado que mira y convierte lo que
 * leen en `PaginaVista`. Sin "use server" ni server-only: lo importa un componente de cliente. No importa
 * `rutaPedido` (`src/lib/acceso/cookie.ts` es server-only): arma la ruta él mismo. P4·T4 suma el panel.
 */
import {
  confirmarFotoAction,
  enviarMensajeAction,
  leerMensajesAction,
  marcarLeidaAction,
  prepararFotoAction,
} from "@/lib/datos/acciones-chat";
import { vistaDeClienta, type PaginaVista } from "@/lib/chat/vista";

export type ClaveCanal = { lado: "clienta"; numero: string | null };
export type RespuestaCanal<T> = { ok: true; datos: T } | { ok: false; codigo: string; error: string };
export interface CanalChat {
  leer(e: { desdeId?: number; antesId?: number }): Promise<RespuestaCanal<PaginaVista>>;
  /** `pedido`: el número (clienta) o el id (panel) del pedido marcado; nulo, ninguno. */
  enviar(e: {
    pedido: string | null;
    texto: string;
    fotos: string[];
    vistoHasta: number;
  }): Promise<RespuestaCanal<{ mensajeId: number }>>;
  prepararFoto(e: { mime: string; tamano: number }): Promise<RespuestaCanal<{ ruta: string; token: string }>>;
  confirmarFoto(ruta: string): Promise<RespuestaCanal<{ fotoId: string }>>;
  /** Nunca falla a la vista: un error se ignora y la siguiente lectura lo vuelve a intentar. */
  marcarLeida(hastaId: number): Promise<void>;
  urlFoto(fotoId: string): string;
}

const fallo = (r: { codigo: string; error: string }) => ({ ok: false as const, codigo: r.codigo, error: r.error });

export function canalClienta(numero: string | null): CanalChat {
  return {
    async leer(e) {
      const r = await leerMensajesAction({ numero, ...e });
      return r.ok ? { ok: true, datos: vistaDeClienta(r.pagina, numero) } : fallo(r);
    },
    async enviar(e) {
      const r = await enviarMensajeAction({ numero, ...e });
      return r.ok ? { ok: true, datos: { mensajeId: r.mensajeId } } : fallo(r);
    },
    async prepararFoto(e) {
      const r = await prepararFotoAction({ numero, ...e });
      return r.ok ? { ok: true, datos: { ruta: r.ruta, token: r.token } } : fallo(r);
    },
    async confirmarFoto(ruta) {
      const r = await confirmarFotoAction({ numero, ruta });
      return r.ok ? { ok: true, datos: { fotoId: r.fotoId } } : fallo(r);
    },
    async marcarLeida(hastaId) {
      try {
        await marcarLeidaAction({ numero, hastaId });
      } catch {
        // La siguiente lectura lo vuelve a intentar.
      }
    },
    urlFoto(fotoId) {
      return numero
        ? `/pedido/${encodeURIComponent(numero)}/mensajes/foto/${fotoId}`
        : `/cuenta/mensajes/foto/${fotoId}`;
    },
  };
}

export function canalDe(clave: ClaveCanal): CanalChat {
  return canalClienta(clave.numero);
}
```

Crear `saskesita/src/components/chat/Burbuja.tsx`:

```tsx
import type { MensajeVista } from "@/lib/chat/vista";
import { formatearInstante } from "@/lib/fechas";

/**
 * Un mensaje (diseño 4.3). El texto va como texto de React, con sus saltos de línea: una dirección web
 * no se vuelve enlace (decisión 10). Con solo fotos no pinta párrafo y dice cuántas a los lectores de
 * pantalla. Cada miniatura apunta a una ruta propia que firma por 120 s (diseño 8). Safari pinta la hora
 * distinta que el servidor («12:00 pm» contra «12:00 p.m.»): el `<time>` lleva `suppressHydrationWarning`.
 */
const CUANDO: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
};

export function Burbuja({
  mensaje: m,
  urlFoto,
  onVerFoto,
}: {
  mensaje: MensajeVista;
  urlFoto: (fotoId: string) => string;
  onVerFoto: (fotoId: string) => void;
}) {
  const fotos = m.fotos.length;
  return (
    <li className={`flex ${m.mio ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] rounded-[14px] border px-4 py-3 ${
          m.mio ? "border-rosa-vivo/30 bg-rosa-suave" : "border-linea bg-white"
        }`}
      >
        <p className="mb-1 flex flex-wrap items-baseline gap-x-2 text-[12px] text-gris">
          <span className="font-semibold text-tinta">{m.firma}</span>
          <time dateTime={m.creadoEn} suppressHydrationWarning>
            {formatearInstante(m.creadoEn, CUANDO)}
          </time>
        </p>
        {m.pedido ? (
          <p className="mb-1 text-[12px] text-gris">
            {m.pedido.href ? (
              <a href={m.pedido.href} className="underline">
                Sobre el pedido {m.pedido.numero}
              </a>
            ) : (
              <>Sobre el pedido {m.pedido.numero}</>
            )}
          </p>
        ) : null}
        {m.texto ? <p className="whitespace-pre-wrap break-words text-[14px] text-tinta">{m.texto}</p> : null}
        {fotos > 0 ? (
          <ul className="mt-2 flex flex-wrap gap-2">
            {m.fotos.map((id, i) => (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => onVerFoto(id)}
                  className="block overflow-hidden rounded-[10px] border border-linea hover:border-rosa-vivo"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- la ruta propia responde 302 a una URL firmada (diseño 8) */}
                  <img
                    src={urlFoto(id)}
                    alt={`Foto ${i + 1} de ${fotos}`}
                    loading="lazy"
                    className="h-24 w-24 object-cover"
                  />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {!m.texto && fotos > 0 ? <span className="sr-only">{fotos === 1 ? "1 foto" : `${fotos} fotos`}</span> : null}
      </div>
    </li>
  );
}
```

Crear `saskesita/src/components/chat/VisorFoto.tsx`:

```tsx
"use client";

import { useEffect, useRef } from "react";

/**
 * Una foto del chat en grande (diseño 4.3): un <dialog> nativo, como ZoomFoto. Esc o «Cerrar» lo cierran y
 * el navegador devuelve el foco a la miniatura.
 */
export function VisorFoto({ src, alt, alCerrar }: { src: string; alt: string; alCerrar: () => void }) {
  const dialogo = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialogo.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialogo}
      aria-label={alt}
      onClose={alCerrar}
      className="m-auto max-h-[92vh] w-[min(94vw,900px)] max-w-none overflow-hidden rounded-[16px] border border-linea bg-crema p-0 backdrop:bg-tinta/70"
    >
      <form method="dialog" className="flex justify-end p-3">
        <button className="rounded-full border border-linea bg-white px-4 py-2 text-[13px] font-semibold text-tinta hover:border-rosa-vivo">
          Cerrar
        </button>
      </form>
      {/* eslint-disable-next-line @next/next/no-img-element -- la ruta propia responde 302 a una URL firmada (diseño 8) */}
      <img src={src} alt={alt} className="mx-auto block max-h-[80vh] w-auto object-contain px-3 pb-3" />
    </dialog>
  );
}
```

Crear `saskesita/src/components/chat/CajaMensaje.tsx`:

```tsx
"use client";

import { useId, useRef } from "react";
import { MAX_FOTOS_MENSAJE, MAX_TEXTO, largoChat, normalizarTextoChat, puedeEnviar } from "@/lib/chat/reglas";

/** Una foto agregada a la caja: `vista` es la URL local de la vista previa. */
export interface FotoCaja {
  clave: string;
  vista: string;
  estado: "subiendo" | "lista" | "error";
  fotoId: string | null;
  error: string | null;
}

const MILES = new Intl.NumberFormat("es-MX");
const BOTON =
  "inline-flex items-center gap-2 rounded-full border px-5 py-[10px] text-[13px] font-semibold transition-opacity disabled:cursor-not-allowed disabled:opacity-60";

/**
 * La caja (diseño 4.3): «Tu mensaje» con su contador (cuenta como la base, sin maxLength), «Agregar fotos»
 * (hasta 3, jpeg/png/webp, sin capture), «Enviar», el pedido marcado y los errores. Las dos líneas de
 * comprobante y CLABE salen solo del lado de la clienta.
 */
export function CajaMensaje(p: {
  lado: "clienta" | "panel";
  texto: string;
  onTexto: (texto: string) => void;
  fotos: FotoCaja[];
  onAgregarFotos: (archivos: File[]) => void;
  onQuitarFoto: (clave: string) => void;
  /** Clienta: el número del chip. Panel: el id elegido en la lista. */
  pedido: string | null;
  onPedido: (pedido: string | null) => void;
  pedidos?: { valor: string; etiqueta: string }[];
  enviando: boolean;
  error: string | null;
  onEnviar: () => void;
}) {
  const id = useId();
  const entrada = useRef<HTMLInputElement>(null);
  const largo = largoChat(normalizarTextoChat(p.texto));
  const listas = p.fotos.filter((f) => f.estado === "lista").length;
  const puede = puedeEnviar({
    texto: p.texto,
    fotosListas: listas,
    fotosPendientes: p.fotos.length - listas,
    enviando: p.enviando,
  });

  return (
    <form
      className="flex flex-col gap-3 rounded-[14px] border border-linea bg-white p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (puede) p.onEnviar();
      }}
    >
      {p.lado === "clienta" && p.pedido ? (
        <p className="text-[12.5px] text-tinta">
          <span>Sobre el pedido {p.pedido}</span> ·{" "}
          <button type="button" onClick={() => p.onPedido(null)} className="underline">
            Quitar
          </button>
        </p>
      ) : null}
      {p.lado === "panel" && p.pedidos && p.pedidos.length > 0 ? (
        <label className="flex items-center gap-2 text-[12.5px] text-tinta">
          Sobre el pedido
          <select
            value={p.pedido ?? ""}
            onChange={(e) => p.onPedido(e.target.value === "" ? null : e.target.value)}
            className="rounded-[8px] border border-linea bg-white px-2 py-1"
          >
            <option value="">Ninguno</option>
            {p.pedidos.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.etiqueta}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <label htmlFor={`${id}-texto`} className="text-[13px] font-semibold text-tinta">
        Tu mensaje
      </label>
      <textarea
        id={`${id}-texto`}
        value={p.texto}
        onChange={(e) => p.onTexto(e.target.value)}
        rows={3}
        aria-describedby={`${id}-contador`}
        className="w-full resize-y rounded-[10px] border border-linea px-3 py-2 text-[14px] text-tinta"
      />
      <p
        id={`${id}-contador`}
        className={`-mt-2 text-right text-[12px] ${largo > MAX_TEXTO ? "font-semibold text-[#9b2c2c]" : "text-gris"}`}
      >
        {MILES.format(largo)}/{MILES.format(MAX_TEXTO)}
      </p>

      {p.fotos.length > 0 ? (
        <ul className="flex flex-wrap gap-3">
          {p.fotos.map((f, i) => (
            <li key={f.clave} className="flex w-24 flex-col gap-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:) */}
              <img src={f.vista} alt={`Foto ${i + 1} para mandar`} className="h-24 w-24 rounded-[10px] object-cover" />
              <span aria-live="polite" className="text-[11.5px] text-gris">
                {f.estado === "subiendo" ? "Subiendo…" : f.estado === "lista" ? "Lista" : f.error}
              </span>
              <button
                type="button"
                onClick={() => p.onQuitarFoto(f.clave)}
                aria-label={`Quitar la foto ${i + 1}`}
                className="text-left text-[12px] underline"
              >
                Quitar
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={entrada}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="hidden"
          onChange={(e) => {
            const archivos = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (archivos.length > 0) p.onAgregarFotos(archivos);
          }}
        />
        <button
          type="button"
          onClick={() => entrada.current?.click()}
          disabled={p.enviando || p.fotos.length >= MAX_FOTOS_MENSAJE}
          className={`${BOTON} border-linea bg-white text-tinta`}
        >
          Agregar fotos
        </button>
        <button type="submit" disabled={!puede} className={`${BOTON} border-rosa-vivo bg-rosa-vivo text-white`}>
          {p.enviando ? "Enviando…" : "Enviar"}
        </button>
      </div>

      {p.lado === "clienta" ? (
        <>
          <p className="text-[12px] text-gris">
            ¿Es tu comprobante de pago? Súbelo en «Subir comprobante» de tu pedido. Solo si el sitio ya no te deja,
            mándanos aquí una captura y lo revisamos.
          </p>
          <p className="text-[12px] text-gris">
            No mandes aquí tu CLABE: tu cuenta para un reembolso va en «Mi pedido», con un código a tu correo.
          </p>
        </>
      ) : null}

      {p.error ? (
        <p role="alert" className="rounded-[12px] border border-[#E2C5C5] bg-[#F6E7E7] px-3 py-2 text-[12.5px] text-tinta">
          {p.error}
        </p>
      ) : null}
    </form>
  );
}
```

Crear `saskesita/src/components/chat/Conversacion.tsx`:

```tsx
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Burbuja } from "@/components/chat/Burbuja";
import { CajaMensaje, type FotoCaja } from "@/components/chat/CajaMensaje";
import { VisorFoto } from "@/components/chat/VisorFoto";
import { AvisoSimplificado } from "@/components/legal/AvisoSimplificado";
import { TAMANO_MAXIMO } from "@/lib/archivos/firma-archivo";
import { reducir } from "@/lib/archivos/reducir-foto";
import { canalDe, type ClaveCanal } from "@/lib/chat/canal";
import { INTERVALO_MS, MAX_FOTOS_CONVERSACION, MAX_FOTOS_MENSAJE, puedeEnviar } from "@/lib/chat/reglas";
import type { MensajeVista, PaginaVista } from "@/lib/chat/vista";
import { mensajeDeError } from "@/lib/errores/codigos";

export interface PropsConversacion {
  clave: ClaveCanal;
  /** La primera página, ya convertida en el servidor. */
  inicial: PaginaVista;
  /** Panel: la lista «Sobre el pedido» (valor = id del pedido, etiqueta = número). */
  pedidos?: { valor: string; etiqueta: string }[];
  /** Panel: el id de `?pedido=` si está en `pedidos`. Cuenta: el número de `?pedido=` ya revisado (el chip «Sobre el pedido … · Quitar»). */
  pedidoInicial?: string | null;
  /** El texto con que empieza la caja (`textoBorrador`). Nunca texto de la URL. */
  borrador?: string | null;
  /** Panel con la tienda apagada: en lugar de la caja, «La tienda está apagada: por ahora no se pueden mandar mensajes.». */
  apagada?: boolean;
}

/** Junta dos listas por id, sin repetir, en orden ascendente. */
function juntar(a: MensajeVista[], b: MensajeVista[]): MensajeVista[] {
  const porId = new Map<number, MensajeVista>();
  for (const m of [...a, ...b]) porId.set(m.id, m);
  return [...porId.values()].sort((x, y) => x.id - y.id);
}

/**
 * La conversación (diseño 4.3; contrato 5.9), igual para la clienta y el panel. Guarda su propio estado y
 * lee con su canal: cada 10 s con la pestaña visible y al volver a ella. Nunca recarga la página ni llama a
 * router.refresh (G23). Marca leído hasta el último mensaje que mostró, con la pestaña visible y la
 * conversación en pantalla.
 */
export function Conversacion({
  clave,
  inicial,
  pedidos,
  pedidoInicial = null,
  borrador = null,
  apagada = false,
}: PropsConversacion) {
  const [canal] = useState(() => canalDe(clave));
  const esClienta = clave.lado === "clienta";
  const [mensajes, setMensajes] = useState<MensajeVista[]>(inicial.mensajes);
  const [hayAnteriores, setHayAnteriores] = useState(inicial.hayAnteriores);
  const [fotosUsadas, setFotosUsadas] = useState(inicial.fotosUsadas);
  const [cargandoAnteriores, setCargandoAnteriores] = useState(false);
  const [texto, setTexto] = useState(borrador ?? "");
  const [fotos, setFotos] = useState<FotoCaja[]>([]);
  const [pedido, setPedido] = useState<string | null>(pedidoInicial);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [visor, setVisor] = useState<string | null>(null);
  const [visible, setVisible] = useState(() => typeof document === "undefined" || document.visibilityState === "visible");
  const [enPantalla, setEnPantalla] = useState(() => typeof IntersectionObserver === "undefined");
  const registro = useRef<HTMLDivElement>(null);
  const ultimoRef = useRef(0);
  const marcado = useRef(0);
  const siguiente = useRef(0);

  const ultimo = mensajes.length > 0 ? mensajes[mensajes.length - 1].id : 0;

  useEffect(() => {
    ultimoRef.current = ultimo;
  }, [ultimo]);

  const leerNuevos = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const desde = ultimoRef.current;
      const r = await canal.leer(desde > 0 ? { desdeId: desde } : {});
      if (!r.ok) return;
      setMensajes((a) => juntar(a, r.datos.mensajes));
      setFotosUsadas(r.datos.fotosUsadas);
      if (desde === 0) setHayAnteriores(r.datos.hayAnteriores);
    } catch {
      // Red caída: la siguiente vuelta lo vuelve a intentar.
    }
  }, [canal]);

  useEffect(() => {
    const vuelta = window.setInterval(() => void leerNuevos(), INTERVALO_MS);
    const alCambiar = () => {
      const ahora = document.visibilityState === "visible";
      setVisible(ahora);
      if (ahora) void leerNuevos();
    };
    document.addEventListener("visibilitychange", alCambiar);
    return () => {
      window.clearInterval(vuelta);
      document.removeEventListener("visibilitychange", alCambiar);
    };
  }, [leerNuevos]);

  useEffect(() => {
    const el = registro.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observador = new IntersectionObserver(([e]) => setEnPantalla(e.isIntersecting));
    observador.observe(el);
    return () => observador.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || !enPantalla || ultimo <= marcado.current) return;
    marcado.current = ultimo;
    void canal.marcarLeida(ultimo);
  }, [visible, enPantalla, ultimo, canal]);

  async function verAnteriores() {
    if (mensajes.length === 0) return;
    setCargandoAnteriores(true);
    try {
      const r = await canal.leer({ antesId: mensajes[0].id });
      if (!r.ok) return setError(r.error);
      setMensajes((a) => juntar(r.datos.mensajes, a));
      setHayAnteriores(r.datos.hayAnteriores);
    } catch {
      setError(mensajeDeError(null));
    } finally {
      setCargandoAnteriores(false);
    }
  }

  function cambiarFoto(claveFoto: string, cambio: Partial<FotoCaja>) {
    setFotos((a) => a.map((f) => (f.clave === claveFoto ? { ...f, ...cambio } : f)));
  }

  async function subir(archivo: File, claveFoto: string) {
    const falla = (codigoOTexto: { codigo: string } | { texto: string }) =>
      cambiarFoto(claveFoto, {
        estado: "error",
        error: "codigo" in codigoOTexto ? mensajeDeError(codigoOTexto.codigo) : codigoOTexto.texto,
      });
    try {
      const blob = await reducir(archivo, { siempre: true });
      if (!blob || blob.size > TAMANO_MAXIMO) return falla({ codigo: "CHAT_FOTO_INVALIDA" });
      const prep = await canal.prepararFoto({ mime: blob.type, tamano: blob.size });
      if (!prep.ok) return falla({ texto: prep.error });
      // Perezoso: supabase-js solo se baja al subir, no con la página (como SubirComprobante).
      const { createClient } = await import("@/lib/supabase/client");
      const { error: errorSubida } = await createClient()
        .storage.from("mensajes")
        .uploadToSignedUrl(prep.datos.ruta, prep.datos.token, blob, { contentType: "image/jpeg" });
      if (errorSubida) return falla({ codigo: "ERROR_DESCONOCIDO" });
      const conf = await canal.confirmarFoto(prep.datos.ruta);
      if (!conf.ok) return falla({ texto: conf.error });
      cambiarFoto(claveFoto, { estado: "lista", fotoId: conf.datos.fotoId });
    } catch {
      falla({ codigo: "ERROR_DESCONOCIDO" });
    }
  }

  function agregarFotos(archivos: File[]) {
    setError(null);
    const libres = MAX_FOTOS_MENSAJE - fotos.length;
    if (archivos.length > libres) setError(mensajeDeError("CHAT_FOTOS_MAXIMO"));
    const tomadas = archivos.slice(0, Math.max(0, libres));
    if (tomadas.length === 0) return;
    if (fotosUsadas + fotos.length + tomadas.length > MAX_FOTOS_CONVERSACION) {
      return setError(mensajeDeError("CHAT_FOTOS_TOPE"));
    }
    const nuevas = tomadas.map((archivo) => {
      siguiente.current += 1;
      return { archivo, foto: { clave: `f${siguiente.current}`, vista: URL.createObjectURL(archivo), estado: "subiendo" as const, fotoId: null, error: null } };
    });
    setFotos((a) => [...a, ...nuevas.map((n) => n.foto)]);
    for (const n of nuevas) void subir(n.archivo, n.foto.clave);
  }

  function quitarFoto(claveFoto: string) {
    setFotos((a) => {
      const f = a.find((x) => x.clave === claveFoto);
      if (f) URL.revokeObjectURL(f.vista);
      return a.filter((x) => x.clave !== claveFoto);
    });
  }

  async function enviar() {
    const listas = fotos.filter((f) => f.estado === "lista");
    if (!puedeEnviar({ texto, fotosListas: listas.length, fotosPendientes: fotos.length - listas.length, enviando })) {
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      const r = await canal.enviar({
        pedido,
        texto,
        fotos: listas.map((f) => f.fotoId as string),
        vistoHasta: ultimoRef.current,
      });
      // Si falla, el texto y las fotos se quedan (diseño 4.3).
      if (!r.ok) return setError(r.error);
      for (const f of fotos) URL.revokeObjectURL(f.vista);
      setTexto("");
      setFotos([]);
      await leerNuevos();
    } catch {
      setError(mensajeDeError(null));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {hayAnteriores ? (
        <button
          type="button"
          onClick={() => void verAnteriores()}
          disabled={cargandoAnteriores}
          className="self-center rounded-full border border-linea bg-white px-4 py-2 text-[12.5px] font-semibold text-tinta disabled:opacity-60"
        >
          {cargandoAnteriores ? "Cargando…" : "Ver mensajes anteriores"}
        </button>
      ) : null}
      <div ref={registro} role="log" aria-live="polite" aria-label="Mensajes">
        {mensajes.length === 0 ? (
          <p className="text-[13.5px] text-gris">
            {esClienta ? "Todavía no hay mensajes. ¿En qué te ayudamos?" : "Todavía no hay mensajes."}
          </p>
        ) : (
          <ol className="flex flex-col gap-3">
            {mensajes.map((m) => (
              <Burbuja key={m.id} mensaje={m} urlFoto={canal.urlFoto} onVerFoto={setVisor} />
            ))}
          </ol>
        )}
      </div>
      {apagada ? (
        <p role="status" className="rounded-[12px] border border-linea bg-crema px-4 py-3 text-[13.5px] text-tinta">
          La tienda está apagada: por ahora no se pueden mandar mensajes.
        </p>
      ) : (
        <CajaMensaje
          lado={esClienta ? "clienta" : "panel"}
          texto={texto}
          onTexto={setTexto}
          fotos={fotos}
          onAgregarFotos={agregarFotos}
          onQuitarFoto={quitarFoto}
          pedido={pedido}
          onPedido={setPedido}
          pedidos={pedidos}
          enviando={enviando}
          error={error}
          onEnviar={() => void enviar()}
        />
      )}
      {esClienta ? <AvisoSimplificado contexto="mensajes" activo /> : null}
      {visor ? <VisorFoto src={canal.urlFoto(visor)} alt="Foto del mensaje" alCerrar={() => setVisor(null)} /> : null}
    </div>
  );
}
```

- [ ] **Step 4: Correrlas y verlas pasar**

Run: `npx vitest run --project unit tests/unit/chat-vista.test.ts tests/unit/chat-burbuja.test.ts tests/unit/componentes-legales.test.ts`
Expected: PASS: 10 de `chat-vista`, 15 de `chat-burbuja` y todas las de `componentes-legales` (la nueva incluida).

Run: `npx tsc --noEmit && npx eslint src/lib/chat/vista.ts src/lib/chat/canal.ts src/components/chat src/components/legal/AvisoSimplificado.tsx tests/unit/chat-vista.test.ts tests/unit/chat-burbuja.test.ts tests/unit/componentes-legales.test.ts`
Expected: sin errores. Se permiten avisos de `react-hooks/set-state-in-effect` (es `warn` en `eslint.config.mjs`); ninguno de `react-hooks/refs` ni `@next/next/no-img-element`.

- [ ] **Step 5: Commit**

```bash
git add saskesita/src/lib/chat/vista.ts saskesita/src/lib/chat/canal.ts saskesita/src/components/chat/Burbuja.tsx saskesita/src/components/chat/VisorFoto.tsx saskesita/src/components/chat/CajaMensaje.tsx saskesita/src/components/chat/Conversacion.tsx saskesita/src/components/legal/AvisoSimplificado.tsx saskesita/tests/unit/chat-vista.test.ts saskesita/tests/unit/chat-burbuja.test.ts saskesita/tests/unit/componentes-legales.test.ts
git commit -m "$(cat <<'MSG'
feat(chat): conversación, burbujas, caja, visor y aviso de mensajes

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 6: «Mi pedido»: la sección `#mensajes`, el aviso «… · Leer», `ctx.chat` y «Escríbenos sobre este pedido»

**Files:**
- Create: `saskesita/src/components/chat/SeccionMensajesPedido.tsx`
- Create: `saskesita/tests/unit/mi-pedido-chat.test.ts`
- Create: `saskesita/tests/helpers/chat-e2e.ts` (P4·T10 y P5·T7 agregan al final)
- Create: `saskesita/tests/chat-invitada.encendido.spec.ts`
- Modify: `saskesita/src/components/pedido/LoQueSigue.tsx`, solo `ContextoMiPedido`. Ancla: la línea `  consentimientoClabe?: boolean;` (`:42`) dentro de `export interface ContextoMiPedido {`; `chat?` va inmediatamente después, antes de `}` (`:43`).
- Modify: `saskesita/src/components/pedido/VistaMiPedido.tsx`:
  - ancla 1, la línea `import { LoQueSigue } from "./LoQueSigue";` (`:17`): se agregan antes los imports del chat;
  - ancla 2, las líneas `  /** Hueco para el bloque de Mercado Pago que monta 3h antes de «Lo que sigue». */` y `  pago?: React.ReactNode;` (`:44-45`) del tipo de las props, y `  pago = null,` (`:38`) de la desestructuración: se agregan `chat` y `borrador`;
  - ancla 3, la línea `  const estado = presentacionEstado(mi.estado, mi.paso);` (`:47`): `ctx.chat` se arma inmediatamente antes;
  - ancla 4, la línea `    <div className={contexto === "enlace" ? "mx-auto max-w-[820px] px-4 py-10 sm:px-7" : ""}>` (`:80`): `<AvisoMensajesPedido>` va inmediatamente después;
  - ancla 5, la línea `          consentimientoClabe: config.consentimientoExpresoClabe === true,` (`:130`) del `ctx` de `<LoQueSigue>`: `chat` va inmediatamente después;
  - ancla 6, la línea ``      <section className={`mb-[22px] ${SECCION}`}>`` (`:134`, la de «Artículos»): la sección o el enlace van inmediatamente antes.
- Modify: `saskesita/src/app/(tienda)/pedido/[numero]/page.tsx`: la firma `export default async function MiPedidoPage({ params }: { params: Promise<{ numero: string }> }) {` (`:17`) y su cuerpo (`:18-21`), completos abajo.
- Modify: `saskesita/tests/unit/mi-pedido-vista.test.ts`. Ancla: la línea `vi.mock("@/lib/datos/acciones-pedido", () => ({ iniciarPagoMercadoPagoAction: vi.fn() }));` (`:18`); el doble de `acciones-chat` va inmediatamente después. Sin él, `VistaMiPedido` ahora llega a `acciones-chat.ts`, que importa `server-only`, y la prueba de hoy deja de cargar (Notas para quien ejecuta, punto 2).

**Interfaces:**
- Consumes: `ChatDeMiPedido`, `PaginaClienta` (5.8); `leerChatClienta` (T3); `esClaveBorrador` y `textoBorrador` (T1); `Conversacion` y `vistaDeClienta` (T5); `ConfigCheckout.horario` y `pedidoConfiableActivo`; `_chat_registrar_mensaje` (5.2, 7) en la E2E.
- Produces: `SeccionMensajesPedido` y `AvisoMensajesPedido` (5.9); `ContextoMiPedido.chat?` y las props `chat?` y `borrador?` de `VistaMiPedido` (5.9); `searchParams` de `/pedido/[numero]` (5.9); `seccionMensajes`, `escribirYEnviar`, `adjuntar`, `contestarDesdeLaBase` y `conversacionDe` (5.12); el spec `tests/chat-invitada.encendido.spec.ts` con su `test.describe` principal.

`ctx.chat` del enlace usa `` `/pedido/${encodeURIComponent(mi.numero)}#mensajes` ``, que es lo mismo que `` `${rutaPedido(mi.numero)}#mensajes` `` (`src/lib/acceso/cookie.ts:37-38`). No importa `rutaPedido`: `cookie.ts` es `server-only` y las pruebas unitarias que pintan `VistaMiPedido` dejarían de cargar (Notas para quien ejecuta, punto 2).

- [ ] **Step 1: Las pruebas que fallan**

Crear `saskesita/tests/unit/mi-pedido-chat.test.ts`:

```ts
/**
 * «Mi pedido» con el chat (diseño 4.1, 4.2 y 13.2; contrato 5.9): la sección #mensajes y el aviso «… · Leer»
 * solo en el enlace, el enlace «Escríbenos sobre este pedido» en la cuenta, y nada con la tienda apagada.
 * Sin jsdom: HTML estático, con los módulos de cliente y de servidor simulados.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock("@/lib/datos/acciones-mi-pedido", () => ({
  prepararSubidaAction: vi.fn(),
  confirmarSubidaAction: vi.fn(),
  rotarEnlaceAction: vi.fn(),
  olvidarDispositivoAction: vi.fn(),
}));
vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/datos/acciones-pedido", () => ({ iniciarPagoMercadoPagoAction: vi.fn() }));
vi.mock("@/lib/datos/acciones-chat", () => ({
  leerMensajesAction: vi.fn(),
  enviarMensajeAction: vi.fn(),
  prepararFotoAction: vi.fn(),
  confirmarFotoAction: vi.fn(),
  marcarLeidaAction: vi.fn(),
}));

import { VistaMiPedido } from "@/components/pedido/VistaMiPedido";
import type { ChatDeMiPedido, PaginaClienta } from "@/lib/chat/tipos";
import type { ConfigCheckout } from "@/lib/datos/config-publica";
import type { MiPedido } from "@/lib/mi-pedido/tipos";

const config: ConfigCheckout = {
  tarifas: { estafeta: 200, fedex: 250, correos: 100 }, umbralEnvioGratis: 3000, mostrarAgotados: true, datosBancarios: null,
  contacto: { whatsapp: "+52 744 000 1234" }, proveedor: null, tiemposEntrega: null, tarifasDesde4: {},
  horario: "de lunes a viernes, de 10:00 a 18:00", mercadoPagoActivo: false, pedidoConfiableActivo: true,
  plazosPublicos: null, terminosVersionVigente: "1.0", preventaNoLiquidada: "saldo_a_favor",
  penaTope: "todo_lo_adelantado", legado: "saldo_a_favor",
} as ConfigCheckout;

const mi = {
  numero: "SK-01023", estado: "pendiente_pago", paso: "esperando_pago", tipo: "contado",
  metodo_pago: "transferencia_manual", creado_en: "2026-11-28T18:00:00Z", linea: [],
  renglones: [{
    id: "r1", producto_nombre: "Figura Sakura", variante_desc: null, cantidad: 1, precio_unitario: 850,
    es_preventa: false, anticipo_monto: 0, saldo_monto: 0, llegada_prometida: null, llegada_registrada_en: null,
    cancelado_en: null, cancelacion_causa: null, detalles_empaque: null,
  }],
  totales: { subtotal: 850, descuento: 0, envio: 200, total: 1050, saldo_aplicado: 0, pagado: 0, por_pagar_ahora: 1050 },
  pago: {
    concepto: "completo", tipo: "transferencia_manual", monto: 1050, vence_en: "2026-12-05T18:00:00Z",
    puede_subir: true, motivo_no_subir: null, puede_reemplazar: false, intentos_restantes: 3,
    ronda: [], rondas_previas: [],
  },
  datos_bancarios: null,
  envio: { destinatario: "QA", calle: null, colonia: "Centro", ciudad: "Acapulco", cp: "39300",
           punto_entrega: null, paqueteria: "estafeta", guia: null, guia_existencia: null },
  cancelacion: null, compensaciones: [],
  cancelar: { puede_cancelar: false, solo_preventa: false, cancelar_hasta: null, devolucion: null },
  mixto_atrasado: null, terminos: { version: "1.0", aceptados_en: "2026-11-28T18:00:00Z" },
  contacto: { correo_enmascarado: "qa***@ejemplo.test", telefono_ultimos4: "0001", horario: null },
  por_sesion: false,
} as MiPedido;

const pagina = (sinLeer: number, escribio = true): PaginaClienta => ({
  conversacion: { id: "c1", estado: "abierta", sin_leer: sinLeer, fotos_usadas: 0, clienta_escribio: escribio },
  mensajes: [
    { id: 1, autor: "clienta", firma: null, texto: "Hola", creado_en: "2026-12-28T18:00:00Z", pedido_numero: null, fotos: [] },
    { id: 2, autor: "tienda", firma: "Saskesita", texto: "¡Hola!", creado_en: "2026-12-28T18:05:00Z", pedido_numero: null, fotos: [] },
  ],
  hay_anteriores: false,
});

const html = (o: {
  contexto?: "enlace" | "cuenta";
  chat?: ChatDeMiPedido | null;
  borrador?: string | null;
  activo?: boolean;
}) =>
  renderToStaticMarkup(
    createElement(VistaMiPedido, {
      mi,
      config: { ...config, pedidoConfiableActivo: o.activo ?? true },
      contexto: o.contexto ?? "enlace",
      haySesion: o.contexto === "cuenta",
      chat: o.chat,
      borrador: o.borrador,
    }),
  );
const texto = (t: string) => t.replace(/<[^>]+>/g, "");

describe("«Mi pedido» por enlace con el chat", () => {
  it("la sección id=mensajes «Mensajes con la tienda», después de «Lo que sigue» y antes de «Artículos»", () => {
    const h = html({ chat: pagina(0) });
    expect(h).toContain('id="mensajes"');
    const t = texto(h);
    expect(t).toContain("Mensajes con la tienda");
    expect(t).toContain("Contestamos de lunes a viernes, de 10:00 a 18:00");
    expect(t).toContain("Tu mensaje");
    expect(t.indexOf("Lo que sigue")).toBeLessThan(t.indexOf("Mensajes con la tienda"));
    expect(t.indexOf("Mensajes con la tienda")).toBeLessThan(t.indexOf("Artículos"));
  });

  it("el borrador empieza la caja", () => {
    expect(html({ chat: pagina(0), borrador: "Ya subí mi comprobante." })).toContain(">Ya subí mi comprobante.</textarea>");
  });

  it("con algo sin leer, arriba «Saskesita te contestó · Leer» a #mensajes; si la tienda escribió primero, «te escribió»", () => {
    const h = html({ chat: pagina(1) });
    expect(texto(h)).toContain("Saskesita te contestó · Leer");
    expect(h).toContain('<a href="#mensajes"');
    expect(texto(h).indexOf("Saskesita te contestó")).toBeLessThan(texto(h).indexOf("Pedido #SK-01023"));
    expect(texto(html({ chat: pagina(1, false) }))).toContain("Saskesita te escribió · Leer");
    expect(texto(html({ chat: pagina(0) }))).not.toContain("· Leer");
  });

  it("pedido de una cuenta: «Este pedido es de una cuenta» con el enlace a Mi cuenta → Mensajes, sin caja", () => {
    const h = html({ chat: { enCuenta: true } });
    expect(texto(h)).toContain("Este pedido es de una cuenta. Escríbenos desde Mi cuenta → Mensajes");
    expect(h).toContain('href="/cuenta/mensajes?pedido=SK-01023"');
    expect(h).not.toContain("<textarea");
    expect(texto(h)).not.toContain("· Leer");
  });

  it("si la lectura falló (chat nulo) o la tienda está apagada: ni sección ni aviso", () => {
    for (const h of [html({ chat: null }), html({ chat: pagina(1), activo: false })]) {
      expect(h).not.toContain('id="mensajes"');
      expect(texto(h)).not.toContain("Mensajes con la tienda");
      expect(texto(h)).not.toContain("· Leer");
    }
  });
});

describe("«Mi pedido» en la cuenta con el chat", () => {
  it("«Escríbenos sobre este pedido» a /cuenta/mensajes?pedido=…, sin sección ni aviso", () => {
    const h = html({ contexto: "cuenta", chat: null });
    expect(h).toMatch(/<a href="\/cuenta\/mensajes\?pedido=SK-01023"[^>]*>Escríbenos sobre este pedido<\/a>/);
    expect(h).not.toContain('id="mensajes"');
  });

  it("con la tienda apagada, sin el enlace", () => {
    expect(texto(html({ contexto: "cuenta", activo: false }))).not.toContain("Escríbenos sobre este pedido");
  });
});
```

Crear `saskesita/tests/chat-invitada.encendido.spec.ts`:

```ts
/**
 * P3·T6 · Diseño 15.2-2: la invitada escribe en «Mensajes con la tienda» de «Mi pedido» y la tienda
 * contesta; su enlace vence, recibe uno nuevo y ve la misma conversación. Sin correo (P3-5): la respuesta
 * de la tienda sale de la base (contestarDesdeLaBase) y el enlace nuevo de tokenDe, que es lo que hace
 * «Envíame un enlace nuevo» sin el correo. Corre con la tienda encendida en la base LOCAL:
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/chat-invitada.encendido.spec.ts
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { nuevoContexto } from "./helpers/acceso";
import { contestarDesdeLaBase, conversacionDe, escribirYEnviar, seccionMensajes } from "./helpers/chat-e2e";
import { crearUsuario } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";
import { consultaPg, pedidoConToken, tokenDe } from "./helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });

test.describe("E2E · mensajes de la invitada en «Mi pedido» con la tienda encendida", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );

  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
  });
  test.afterAll(async () => {
    await apagarTienda();
    await limpiarTodo();
  });

  test("escribe, la tienda contesta sin recargar y, con un enlace nuevo, ve la misma conversación (15.2-2)", async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    const p = await pedidoConToken();
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    await page.goto(`/p/${p.token}`);
    await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
    const seccion = seccionMensajes(page);
    const registro = seccion.getByRole("log");

    await test.step("1. «Mensajes con la tienda», vacía, y pasa axe", async () => {
      await expect(seccion.getByText("Todavía no hay mensajes. ¿En qué te ayudamos?")).toBeVisible();
      const axe = await new AxeBuilder({ page }).include("#mensajes").withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    });

    await test.step("2. Escribe y su mensaje sale firmado «Tú»", async () => {
      await escribirYEnviar(page, "Hola, ¿cuándo llega mi pedido?");
      await expect(registro.getByText("Hola, ¿cuándo llega mi pedido?")).toBeVisible();
      await expect(registro.getByText("Tú", { exact: true })).toBeVisible();
    });

    const conversacionId = await conversacionDe({ pedidoId: p.id });
    expect(conversacionId, "la conversación es del pedido").not.toBeNull();

    await test.step("3. La tienda contesta y sale en menos de 15 s, firmada «Saskesita», sin recargar", async () => {
      await page.evaluate(() => {
        (window as Window & { sinRecargar?: boolean }).sinRecargar = true;
      });
      await contestarDesdeLaBase({ conversacionId: conversacionId!, texto: "Sale mañana por Estafeta." });
      await expect(registro.getByText("Sale mañana por Estafeta.")).toBeVisible({ timeout: 15_000 });
      await expect(registro.getByText("Saskesita", { exact: true })).toBeVisible();
      expect(await page.evaluate(() => (window as Window & { sinRecargar?: boolean }).sinRecargar)).toBe(true);
    });

    await test.step("4. Con algo sin leer, arriba «Saskesita te contestó · Leer», que baja a #mensajes", async () => {
      await page.goto("about:blank");
      await contestarDesdeLaBase({ conversacionId: conversacionId!, texto: "Te mandamos la guía al rato." });
      await page.goto(`/pedido/${p.numero}`);
      await expect(page.getByText("Saskesita te contestó")).toBeVisible();
      await page.getByRole("link", { name: "Leer", exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}#mensajes$`));
    });

    await test.step("5. El enlace vence: /p/<token> manda a recuperarlo", async () => {
      await consultaPg(
        "update public.pedido_accesos set expira_en = now() - interval '1 minute' where token_hash = public._hash($1)",
        [p.token],
      );
      await page.goto(`/p/${p.token}`);
      await expect(page).toHaveURL(/\/pedido\/recuperar\?motivo=vencido$/);
    });

    await test.step("6. Con un enlace nuevo, en otro navegador, la misma conversación y el borrador de ?escribir=", async () => {
      const nuevo = await tokenDe(p.id);
      const otro = await nuevoContexto(browser);
      const pagina = await otro.newPage();
      await pagina.goto(`/p/${nuevo}`);
      await expect(pagina).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
      const log = seccionMensajes(pagina).getByRole("log");
      for (const t of ["Hola, ¿cuándo llega mi pedido?", "Sale mañana por Estafeta.", "Te mandamos la guía al rato."]) {
        await expect(log.getByText(t)).toBeVisible();
      }
      expect(await conversacionDe({ pedidoId: p.id })).toBe(conversacionId);

      const caja = seccionMensajes(pagina).getByRole("textbox", { name: "Tu mensaje" });
      await pagina.goto(`/pedido/${p.numero}?escribir=cancelar`);
      await expect(caja).toHaveValue(`Quiero cancelar mi pedido ${p.numero}.`);
      await pagina.goto(`/pedido/${p.numero}?escribir=${encodeURIComponent("hola <b>")}`);
      await expect(caja).toHaveValue("");
      await otro.close();
    });
    await contexto.close();
  });

  test("un pedido de una cuenta abierto con su enlace manda a «Mi cuenta → Mensajes»", async ({ browser }) => {
    const ana = await crearUsuario();
    const p = await pedidoConToken({ sb: ana.sb });
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    await page.goto(`/p/${p.token}`);
    await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
    const seccion = seccionMensajes(page);
    await expect(seccion.getByText("Este pedido es de una cuenta.")).toBeVisible();
    await expect(seccion.getByRole("link", { name: "Escríbenos desde Mi cuenta → Mensajes" })).toHaveAttribute(
      "href",
      `/cuenta/mensajes?pedido=${encodeURIComponent(p.numero)}`,
    );
    await expect(seccion.getByRole("textbox", { name: "Tu mensaje" })).toHaveCount(0);
    expect(await conversacionDe({ pedidoId: p.id })).toBeNull();
    await contexto.close();
  });
});
```

En `saskesita/tests/unit/mi-pedido-vista.test.ts`, inmediatamente después de la línea `vi.mock("@/lib/datos/acciones-pedido", () => ({ iniciarPagoMercadoPagoAction: vi.fn() }));`, agregar:

```ts
vi.mock("@/lib/datos/acciones-chat", () => ({
  leerMensajesAction: vi.fn(),
  enviarMensajeAction: vi.fn(),
  prepararFotoAction: vi.fn(),
  confirmarFotoAction: vi.fn(),
  marcarLeidaAction: vi.fn(),
}));
```

- [ ] **Step 2: Correrlas y verlas fallar**

Run: `npx vitest run --project unit tests/unit/mi-pedido-chat.test.ts tests/unit/mi-pedido-vista.test.ts`
Expected: FAIL en `mi-pedido-chat`, 5 de sus 7 pruebas: la sección, el aviso y el enlace no salen (`VistaMiPedido` ignora `chat`). Las 2 que no esperan la sección (chat nulo o tienda apagada, y la cuenta con la tienda apagada) ya pasan. `mi-pedido-vista` sigue en verde.

Run: `PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/chat-invitada.encendido.spec.ts`
Expected: FAIL al cargar, con `Cannot find module './helpers/chat-e2e'`. Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`).

- [ ] **Step 3: El código mínimo**

Crear `saskesita/tests/helpers/chat-e2e.ts`:

```ts
/**
 * Ayudantes de Playwright para el chat (contrato 5.12). P3·T6 crea los de la clienta; P4·T10 y P5·T7
 * agregan los suyos al final.
 */
import { expect, type Locator, type Page } from "@playwright/test";
import { consultaPg } from "./pedido-confiable";

// P3·T6
/** La región de la conversación: «Mensajes con la tienda» en «Mi pedido» o la de «Mi cuenta → Mensajes». */
export function seccionMensajes(page: Page): Locator {
  return page.getByRole("region", { name: /^Mensajes con (la tienda|Saskesita)$/ });
}

/** Escribe en «Tu mensaje», pulsa «Enviar» y espera a que la caja quede vacía (el envío salió bien). */
export async function escribirYEnviar(page: Page, texto: string): Promise<void> {
  const seccion = seccionMensajes(page);
  const caja = seccion.getByRole("textbox", { name: "Tu mensaje" });
  await caja.fill(texto);
  await seccion.getByRole("button", { name: "Enviar" }).click();
  await expect(caja).toHaveValue("", { timeout: 15_000 });
}

/** Elige fotos con «Agregar fotos» y espera a que ninguna siga «Subiendo…». */
export async function adjuntar(
  page: Page,
  archivos: { name: string; mimeType: string; buffer: Buffer }[],
): Promise<void> {
  const seccion = seccionMensajes(page);
  await seccion.locator('input[type="file"]').setInputFiles(archivos);
  await expect(seccion.getByText("Subiendo…")).toHaveCount(0, { timeout: 30_000 });
}

/** _chat_registrar_mensaje como postgres, del lado de la tienda: el mismo efecto que contestar en el panel. */
export async function contestarDesdeLaBase(o: {
  conversacionId: string;
  texto: string;
  personalId?: string | null;
}): Promise<number> {
  const [f] = await consultaPg<{ r: { ok: boolean; mensaje_id?: number; error?: string } }>(
    "select public._chat_registrar_mensaje($1::uuid, 'tienda', $2::uuid, null, null, $3, '{}'::uuid[], 0) as r",
    [o.conversacionId, o.personalId ?? null, o.texto],
  );
  if (!f.r.ok) throw new Error(`contestarDesdeLaBase: ${f.r.error}`);
  return Number(f.r.mensaje_id);
}

export async function conversacionDe(o: { clienteId?: string; pedidoId?: string }): Promise<string | null> {
  if (!o.clienteId && !o.pedidoId) return null;
  const filas = await consultaPg<{ id: string }>(
    "select id from public.conversaciones where cliente_id = $1::uuid or pedido_id = $2::uuid",
    [o.clienteId ?? null, o.pedidoId ?? null],
  );
  return filas[0]?.id ?? null;
}
```

En `saskesita/src/components/pedido/LoQueSigue.tsx`, inmediatamente después de la línea `  consentimientoClabe?: boolean;` de `ContextoMiPedido`, agregar:

```ts
  /** Con la tienda encendida y el chat leído: a dónde escribir un mensaje. Nulo: WhatsApp, como hoy (diseño 13.2). */
  chat?: { href: string } | null;
```

Crear `saskesita/src/components/chat/SeccionMensajesPedido.tsx`:

```tsx
import Link from "next/link";
import { Conversacion } from "@/components/chat/Conversacion";
import type { ChatDeMiPedido, PaginaClienta } from "@/lib/chat/tipos";
import { vistaDeClienta } from "@/lib/chat/vista";

/**
 * «Mensajes con la tienda» en «Mi pedido» por enlace (diseño 4.2; contrato 5.9). De servidor: la
 * conversación es de cliente y lee con sus acciones. El pedido de una cuenta manda a «Mi cuenta → Mensajes»
 * (CHAT_EN_TU_CUENTA): una cuenta tiene una sola conversación.
 */
const SECCION = "mb-[22px] scroll-mt-6 overflow-hidden rounded-[16px] border border-linea bg-white";
const CABEZA = "border-b border-linea bg-crema px-6 py-4 font-serif text-[18px] text-tinta";

/** La sección id="mensajes" «Mensajes con la tienda» de «Mi pedido» (enlace). */
export function SeccionMensajesPedido({
  numero,
  chat,
  borrador,
  horario,
}: {
  numero: string;
  chat: ChatDeMiPedido;
  borrador: string | null;
  horario: string | null;
}) {
  return (
    <section id="mensajes" aria-labelledby="mensajes-titulo" className={SECCION}>
      <h2 id="mensajes-titulo" className={CABEZA}>
        Mensajes con la tienda
      </h2>
      <div className="px-6 py-5">
        {"enCuenta" in chat ? (
          <p className="text-[14px] text-tinta">
            Este pedido es de una cuenta.{" "}
            <Link href={`/cuenta/mensajes?pedido=${encodeURIComponent(numero)}`} className="font-semibold underline">
              Escríbenos desde Mi cuenta → Mensajes
            </Link>
          </p>
        ) : (
          <>
            {horario ? <p className="mb-4 text-[13px] text-gris">Contestamos {horario}</p> : null}
            <Conversacion
              clave={{ lado: "clienta", numero }}
              inicial={vistaDeClienta(chat, numero)}
              borrador={borrador}
            />
          </>
        )}
      </div>
    </section>
  );
}

/** «Saskesita te contestó · Leer» (o «Saskesita te escribió · Leer» si `clienta_escribio` es falso), a #mensajes. Nulo sin nada por leer. */
export function AvisoMensajesPedido({ pagina }: { pagina: PaginaClienta }) {
  const c = pagina.conversacion;
  if (!c || c.sin_leer <= 0) return null;
  return (
    <p className="mb-4 rounded-[12px] border border-[#BFDCC4] bg-[#E6F1E8] px-4 py-3 text-[13.5px] text-verde-osc">
      {c.clienta_escribio ? "Saskesita te contestó" : "Saskesita te escribió"} ·{" "}
      <a href="#mensajes" className="font-semibold underline">
        Leer
      </a>
    </p>
  );
}
```

En `saskesita/src/components/pedido/VistaMiPedido.tsx`:

1. Inmediatamente antes de la línea `import { LoQueSigue } from "./LoQueSigue";`, agregar:

```ts
import { AvisoMensajesPedido, SeccionMensajesPedido } from "@/components/chat/SeccionMensajesPedido";
import type { ChatDeMiPedido } from "@/lib/chat/tipos";
```

2. En la desestructuración, cambiar la línea `  pago = null,` por:

```ts
  pago = null,
  chat = null,
  borrador = null,
```

y en el tipo de las props, inmediatamente después de la línea `  pago?: React.ReactNode;`, agregar:

```ts
  /** Lo que leyó `leerChatClienta` (solo el enlace); nulo si no se leyó o falló. */
  chat?: ChatDeMiPedido | null;
  /** El texto con que empieza la caja (`textoBorrador` de `?escribir=`). */
  borrador?: string | null;
```

3. Inmediatamente antes de la línea `  const estado = presentacionEstado(mi.estado, mi.paso);`, agregar:

```ts
  // Contrato 5.9: a dónde escribir un mensaje. Nulo deja «Mi pedido» con WhatsApp, como hoy (diseño 4.4 y 13.2).
  // En el enlace es `${rutaPedido(mi.numero)}#mensajes`, armado aquí: cookie.ts es server-only.
  const hrefCuenta = `/cuenta/mensajes?pedido=${encodeURIComponent(mi.numero)}`;
  const ctxChat: { href: string } | null = !config.pedidoConfiableActivo
    ? null
    : contexto === "cuenta"
      ? { href: hrefCuenta }
      : chat === null
        ? null
        : "enCuenta" in chat
          ? { href: hrefCuenta }
          : { href: `/pedido/${encodeURIComponent(mi.numero)}#mensajes` };
  const paginaChat = ctxChat && contexto === "enlace" && chat && !("enCuenta" in chat) ? chat : null;
```

4. Inmediatamente después de la línea `    <div className={contexto === "enlace" ? "mx-auto max-w-[820px] px-4 py-10 sm:px-7" : ""}>`, agregar:

```tsx
      {paginaChat ? <AvisoMensajesPedido pagina={paginaChat} /> : null}
```

5. Inmediatamente después de la línea `          consentimientoClabe: config.consentimientoExpresoClabe === true,`, agregar:

```ts
          chat: ctxChat,
```

6. Inmediatamente antes de la línea ``      <section className={`mb-[22px] ${SECCION}`}>`` (la de «Artículos»), agregar:

```tsx
      {ctxChat && contexto === "enlace" && chat ? (
        <SeccionMensajesPedido numero={mi.numero} chat={chat} borrador={borrador} horario={config.horario} />
      ) : null}
      {ctxChat && contexto === "cuenta" ? (
        <p className="mb-[22px]">
          <a
            href={ctxChat.href}
            className="inline-flex items-center gap-2 rounded-full border border-rosa-vivo bg-white px-5 py-[10px] text-[13px] font-semibold text-tinta hover:bg-rosa-suave"
          >
            Escríbenos sobre este pedido
          </a>
        </p>
      ) : null}
```

Reemplazar `saskesita/src/app/(tienda)/pedido/[numero]/page.tsx` completo por:

```tsx
import type { Metadata } from "next";
import { SinAcceso } from "@/components/pedido/SinAcceso";
import { VistaMiPedido } from "@/components/pedido/VistaMiPedido";
import { leerChatClienta } from "@/lib/chat/leer";
import { esClaveBorrador, textoBorrador } from "@/lib/chat/reglas";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { leerMiPedido } from "@/lib/mi-pedido/leer";

export const metadata: Metadata = {
  title: "Mi pedido · Saskesita",
  robots: { index: false, follow: false },
};

/**
 * «Mi pedido» por enlace privado (cookie `sk_token` de esta ruta) o por la
 * sesión de la dueña del pedido (spec §4). Sin acceso no se muestra nada del
 * pedido: solo cómo recuperarlo. Con la tienda encendida lee también el chat
 * (diseño 4.2); `?escribir=` solo acepta las claves de BORRADORES (diseño 7.4).
 */
export default async function MiPedidoPage({
  params,
  searchParams,
}: {
  params: Promise<{ numero: string }>;
  searchParams: Promise<{ escribir?: string }>;
}) {
  const [{ numero }, { escribir }] = await Promise.all([params, searchParams]);
  const [{ mi, haySesion }, config] = await Promise.all([leerMiPedido(numero), obtenerConfigCheckout()]);
  if (!mi) return <SinAcceso numero={numero} whatsapp={config.contacto?.whatsapp ?? null} />;
  const chat = config.pedidoConfiableActivo ? await leerChatClienta(numero) : null;
  const borrador = esClaveBorrador(escribir) ? textoBorrador(escribir, mi.numero) : null;
  return (
    <VistaMiPedido mi={mi} config={config} contexto="enlace" haySesion={haySesion} chat={chat} borrador={borrador} />
  );
}
```

- [ ] **Step 4: Correrlas y verlas pasar**

Run: `npx vitest run --project unit tests/unit/mi-pedido-chat.test.ts tests/unit/mi-pedido-vista.test.ts tests/unit/lo-que-sigue-pago.test.ts tests/unit/lo-que-sigue-acciones.test.ts`
Expected: PASS (las de `lo-que-sigue-*` no cambian: `ctx.chat` todavía no se usa).

Run: `npx tsc --noEmit && npx eslint src/components/chat/SeccionMensajesPedido.tsx src/components/pedido/VistaMiPedido.tsx src/components/pedido/LoQueSigue.tsx "src/app/(tienda)/pedido/[numero]/page.tsx" tests/unit/mi-pedido-chat.test.ts tests/unit/mi-pedido-vista.test.ts tests/helpers/chat-e2e.ts tests/chat-invitada.encendido.spec.ts`
Expected: sin errores.

Run: `npx supabase status && PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/chat-invitada.encendido.spec.ts`
Expected: PASS, 2 pruebas (la tienda queda apagada al terminar: `apagarTienda` en `afterAll`). Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`).

- [ ] **Step 5: Commit**

```bash
git add saskesita/src/components/chat/SeccionMensajesPedido.tsx saskesita/src/components/pedido/LoQueSigue.tsx saskesita/src/components/pedido/VistaMiPedido.tsx "saskesita/src/app/(tienda)/pedido/[numero]/page.tsx" saskesita/tests/unit/mi-pedido-chat.test.ts saskesita/tests/unit/mi-pedido-vista.test.ts saskesita/tests/helpers/chat-e2e.ts saskesita/tests/chat-invitada.encendido.spec.ts
git commit -m "$(cat <<'MSG'
feat(chat): mensajes con la tienda en «Mi pedido»

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 7: «Mi cuenta → Mensajes»

**Files:**
- Create: `saskesita/src/app/(tienda)/cuenta/mensajes/page.tsx`
- Create: `saskesita/tests/unit/cuenta-mensajes.test.ts`
- Create: `saskesita/tests/chat-clienta.encendido.spec.ts` (P4·T10 y P5·T7 agregan sus `test(…)` al final de su `test.describe`, D30)
- Modify: `saskesita/src/app/(tienda)/cuenta/_componentes/nav-lateral.tsx`:
  - ancla 1, la línea `];` que cierra `const ITEMS: { href: string; icono: NombreIcono; texto: string }[] = [` (`:13`): `MENSAJES` va inmediatamente después;
  - ancla 2, la línea `export function NavLateral() {` (`:19`) y la línea `      {ITEMS.map((item) => {` (`:24`).
- Modify: `saskesita/src/app/(tienda)/cuenta/layout.tsx`:
  - ancla 1, la línea `import { obtenerMiCliente } from "@/lib/datos/cuenta";` (`:5`): el import de `obtenerConfigCheckout` va inmediatamente después;
  - ancla 2, la línea `  const cliente = await obtenerMiCliente();` (`:22`);
  - ancla 3, la línea `              <NavLateral />` (`:63`).

**Interfaces:**
- Consumes: `leerChatClienta` (T3), `Conversacion` y `vistaDeClienta` (T5), `esClaveBorrador` y `textoBorrador` (T1), `leerMiPedido(numero, { soloSesion: true })` (`src/lib/mi-pedido/leer.ts:15`), `obtenerConfigCheckout`, `enlaceWhatsApp` (`src/lib/contacto.ts:16`); en la E2E, los ayudantes de T6 y `borrarFotosChatDePrueba` (5.12); la foto es un PNG de verdad porque `reducir` la tiene que poder dibujar (los bytes de `bytesFoto` no son una imagen).
- Produces: la página `/cuenta/mensajes` (5.9); `NavLateral({ conMensajes })` (5.9); el spec `tests/chat-clienta.encendido.spec.ts` con su `test.describe` principal.

- [ ] **Step 1: Las pruebas que fallan**

Crear `saskesita/tests/unit/cuenta-mensajes.test.ts`:

```ts
/**
 * «Mi cuenta → Mensajes» (diseño 4.1 y 4.4; contrato 5.9): el renglón del menú solo con la tienda
 * encendida, y la página apagada o encendida, con el pedido revisado y el borrador.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  ruta: "/cuenta/mensajes",
  config: vi.fn(),
  leerChatClienta: vi.fn(),
  leerMiPedido: vi.fn(),
}));

vi.mock("next/navigation", () => ({ usePathname: () => m.ruta }));
vi.mock("@/lib/datos/config-publica", () => ({ obtenerConfigCheckout: m.config }));
vi.mock("@/lib/chat/leer", () => ({ leerChatClienta: m.leerChatClienta }));
vi.mock("@/lib/mi-pedido/leer", () => ({ leerMiPedido: m.leerMiPedido }));
vi.mock("@/lib/datos/acciones-chat", () => ({
  leerMensajesAction: vi.fn(),
  enviarMensajeAction: vi.fn(),
  prepararFotoAction: vi.fn(),
  confirmarFotoAction: vi.fn(),
  marcarLeidaAction: vi.fn(),
}));

import { NavLateral } from "@/app/(tienda)/cuenta/_componentes/nav-lateral";
import MensajesPage from "@/app/(tienda)/cuenta/mensajes/page";

const texto = (t: string) => t.replace(/<[^>]+>/g, "");
const encendida = {
  pedidoConfiableActivo: true,
  horario: "de lunes a viernes, de 10:00 a 18:00",
  contacto: { whatsapp: "+52 744 000 1234" },
};
const pagina = async (sp: { pedido?: string; escribir?: string } = {}) =>
  renderToStaticMarkup(await MensajesPage({ searchParams: Promise.resolve(sp) }));

beforeEach(() => {
  m.config.mockReset();
  m.leerChatClienta.mockReset();
  m.leerMiPedido.mockReset();
  m.config.mockResolvedValue(encendida);
  m.leerChatClienta.mockResolvedValue({ conversacion: null, mensajes: [], hay_anteriores: false });
  m.leerMiPedido.mockResolvedValue({ mi: null, haySesion: true });
});

describe("NavLateral", () => {
  it("sin conMensajes: los cuatro de hoy, sin «Mensajes»", () => {
    const h = renderToStaticMarkup(createElement(NavLateral));
    expect(h).not.toContain('href="/cuenta/mensajes"');
    expect(texto(h)).toBe("Mis pedidosMis preventas y saldoMis puntosMis datos");
  });

  it("con conMensajes: «Mensajes» segundo, y marcado en su ruta", () => {
    const h = renderToStaticMarkup(createElement(NavLateral, { conMensajes: true }));
    expect(texto(h)).toBe("Mis pedidosMensajesMis preventas y saldoMis puntosMis datos");
    // El orden de los atributos lo decide `Link`: se busca la etiqueta y luego el atributo.
    const enlace = h.match(/<a[^>]*href="\/cuenta\/mensajes"[^>]*>/)?.[0];
    expect(enlace).toContain('aria-current="page"');
  });
});

describe("/cuenta/mensajes", () => {
  it("tienda apagada: «Muy pronto…» con el enlace de WhatsApp, sin conversación ni lectura", async () => {
    m.config.mockResolvedValue({ ...encendida, pedidoConfiableActivo: false });
    const h = await pagina();
    expect(texto(h)).toContain("Muy pronto podrás escribirnos aquí. Mientras, escríbenos por WhatsApp.");
    expect(h).toContain('href="https://wa.me/527440001234');
    expect(h).not.toContain("<textarea");
    expect(m.leerChatClienta).not.toHaveBeenCalled();
  });

  it("encendida: el título, «Contestamos {horario}» y la conversación de la cuenta (sin número)", async () => {
    const h = await pagina();
    const t = texto(h);
    expect(t).toContain("Mensajes con Saskesita");
    expect(t).toContain("Contestamos de lunes a viernes, de 10:00 a 18:00");
    expect(t).toContain("Todavía no hay mensajes. ¿En qué te ayudamos?");
    expect(h).toContain('aria-labelledby="mensajes-titulo"');
    expect(m.leerChatClienta).toHaveBeenCalledWith(null);
  });

  it("si la lectura falla, la conversación vacía (D40)", async () => {
    m.leerChatClienta.mockResolvedValue(null);
    expect(texto(await pagina())).toContain("Todavía no hay mensajes. ¿En qué te ayudamos?");
  });

  it("?pedido= de su cuenta: el chip «Sobre el pedido … · Quitar»; ajeno, nada", async () => {
    m.leerMiPedido.mockResolvedValue({ mi: { numero: "SK-01023" }, haySesion: true });
    expect(texto(await pagina({ pedido: "SK-01023" }))).toContain("Sobre el pedido SK-01023 · Quitar");
    expect(m.leerMiPedido).toHaveBeenCalledWith("SK-01023", { soloSesion: true });
    m.leerMiPedido.mockResolvedValue({ mi: null, haySesion: true });
    expect(texto(await pagina({ pedido: "SK-09999" }))).not.toContain("Sobre el pedido");
  });

  it("?escribir=: el borrador con el número revisado, sin él, o nada si la clave no existe", async () => {
    m.leerMiPedido.mockResolvedValue({ mi: { numero: "SK-01023" }, haySesion: true });
    expect(await pagina({ pedido: "SK-01023", escribir: "cancelar" })).toContain(
      ">Quiero cancelar mi pedido SK-01023.</textarea>",
    );
    expect(await pagina({ escribir: "cancelar" })).toContain(">Quiero cancelar mi pedido.</textarea>");
    expect(await pagina({ escribir: "<b>hola</b>" })).toMatch(/<textarea[^>]*><\/textarea>/);
  });
});
```

Crear `saskesita/tests/chat-clienta.encendido.spec.ts`:

```ts
/**
 * P3·T7 · Diseño 15.2-1 (lo de la clienta): Ana abre su pedido, pulsa «Escríbenos sobre este pedido»,
 * escribe con una foto, luego manda solo una foto, y ve la respuesta firmada «Saskesita» en menos de
 * 15 s sin recargar. La respuesta sale de la base (contestarDesdeLaBase); lo de la dueña en el panel es de
 * P4·T10 y los correos de P5·T7, que agregan sus pruebas al final de este describe. Corre con la tienda
 * encendida en la base LOCAL:
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/chat-clienta.encendido.spec.ts
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, nuevoContexto } from "./helpers/acceso";
import { borrarFotosChatDePrueba } from "./helpers/chat";
import { adjuntar, contestarDesdeLaBase, conversacionDe, escribirYEnviar, seccionMensajes } from "./helpers/chat-e2e";
import { crearUsuario } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";
import { consultaPg, pedidoConToken } from "./helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });

/** Un PNG de 1×1 de verdad: `reducir` lo puede dibujar (los bytes de `bytesFoto` no son una imagen). */
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
  "base64",
);
const foto = (name: string) => ({ name, mimeType: "image/png", buffer: PNG_1X1 });

const conversaciones: string[] = [];

test.describe("E2E · «Mi cuenta → Mensajes» con la tienda encendida", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );

  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
  });
  test.afterAll(async () => {
    await apagarTienda();
    // Lo que subió el navegador no lo anotó `subirFotoClienta`: se borra aquí por su ruta, antes de que
    // `limpiarTodo` (→ `limpiarPorMarca`, que también limpia el depósito `mensajes`; 5.12) borre las filas.
    const subidas = await consultaPg<{ ruta: string }>(
      "select ruta from public.mensajes_fotos where conversacion_id = any($1::uuid[])",
      [conversaciones],
    );
    await borrarFotosChatDePrueba(subidas.map((f) => f.ruta));
    await limpiarTodo();
  });

  test("Ana escribe sobre su pedido con una foto, manda solo una foto y ve la respuesta sin recargar (15.2-1)", async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    const ana = await crearUsuario();
    const p = await pedidoConToken({ sb: ana.sb });
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    await entrarPorPantalla(page, ana.email, ana.password);
    const seccion = seccionMensajes(page);
    const registro = seccion.getByRole("log");

    await test.step("1. «Mensajes» en el menú; la página vacía pasa axe", async () => {
      await page.goto("/cuenta");
      await page.getByRole("link", { name: "Mensajes", exact: true }).click();
      await expect(page).toHaveURL(/\/cuenta\/mensajes$/);
      await expect(page.getByRole("heading", { name: "Mensajes con Saskesita" })).toBeVisible();
      await expect(seccion.getByText("Todavía no hay mensajes. ¿En qué te ayudamos?")).toBeVisible();
      const axe = await new AxeBuilder({ page })
        .include('[aria-labelledby="mensajes-titulo"]')
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    });

    await test.step("2. Desde su pedido, «Escríbenos sobre este pedido» marca el pedido", async () => {
      await page.goto(`/cuenta/pedidos/${encodeURIComponent(p.numero)}`);
      await page.getByRole("link", { name: "Escríbenos sobre este pedido" }).click();
      await expect(page).toHaveURL(new RegExp(`/cuenta/mensajes\\?pedido=${p.numero}$`));
      await expect(seccion.getByText(`Sobre el pedido ${p.numero}`)).toBeVisible();
      await expect(seccion.getByRole("button", { name: "Quitar" })).toBeVisible();
    });

    await test.step("3. Escribe con una foto: sale con su etiqueta y su miniatura", async () => {
      await adjuntar(page, [foto("empaque.png")]);
      await expect(seccion.getByText("Lista", { exact: true })).toBeVisible();
      await escribirYEnviar(page, "¿Me pueden mandar otra foto del empaque?");
      await expect(registro.getByText("¿Me pueden mandar otra foto del empaque?")).toBeVisible();
      await expect(registro.getByRole("link", { name: `Sobre el pedido ${p.numero}` })).toHaveAttribute(
        "href",
        `/cuenta/pedidos/${encodeURIComponent(p.numero)}`,
      );
      await expect(registro.getByRole("button", { name: "Foto 1 de 1" })).toBeVisible();
    });

    const conversacionId = await conversacionDe({ clienteId: ana.clienteId! });
    expect(conversacionId, "la conversación es de la cuenta").not.toBeNull();
    conversaciones.push(conversacionId!);

    await test.step("4. La foto llegó en JPEG y quedó pegada al mensaje marcado con el pedido", async () => {
      const filas = await consultaPg<{ pedido_id: string | null; texto: string; mime: string; ruta: string }>(
        `select m.pedido_id, m.texto, f.mime, f.ruta
           from public.mensajes m join public.mensajes_fotos f on f.mensaje_id = m.id
          where m.conversacion_id = $1`,
        [conversacionId],
      );
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({ pedido_id: p.id, texto: "¿Me pueden mandar otra foto del empaque?", mime: "image/jpeg" });
      expect(filas[0].ruta).toMatch(/\.jpg$/);
    });

    await test.step("5. Un mensaje con solo una foto", async () => {
      await adjuntar(page, [foto("otra.png")]);
      await expect(seccion.getByText("Lista", { exact: true })).toBeVisible();
      await seccion.getByRole("button", { name: "Enviar" }).click();
      await expect(seccion.getByText("Lista", { exact: true })).toHaveCount(0, { timeout: 15_000 });
      await expect(registro.getByText("1 foto", { exact: true })).toHaveCount(1);
      const [solo] = await consultaPg<{ texto: string; fotos: number }>(
        `select m.texto, (select count(*)::int from public.mensajes_fotos f where f.mensaje_id = m.id) as fotos
           from public.mensajes m where m.conversacion_id = $1 order by m.id desc limit 1`,
        [conversacionId],
      );
      expect(solo).toEqual({ texto: "", fotos: 1 });
    });

    await test.step("6. La respuesta sale en menos de 15 s, firmada «Saskesita», sin recargar, y queda leída", async () => {
      await page.evaluate(() => {
        (window as Window & { sinRecargar?: boolean }).sinRecargar = true;
      });
      const id = await contestarDesdeLaBase({ conversacionId: conversacionId!, texto: "¡Claro! Te la mandamos hoy." });
      await expect(registro.getByText("¡Claro! Te la mandamos hoy.")).toBeVisible({ timeout: 15_000 });
      await expect(registro.getByText("Saskesita", { exact: true })).toBeVisible();
      expect(await page.evaluate(() => (window as Window & { sinRecargar?: boolean }).sinRecargar)).toBe(true);
      await expect
        .poll(async () => {
          const [c] = await consultaPg<{ hasta: string }>(
            "select clienta_leyo_hasta::text as hasta from public.conversaciones where id = $1",
            [conversacionId],
          );
          return Number(c.hasta);
        })
        .toBe(id);
    });

    await test.step("7. El visor abre la foto en grande y se cierra con Esc", async () => {
      await registro.getByRole("button", { name: "Foto 1 de 1" }).first().click();
      const visor = page.getByRole("dialog", { name: "Foto del mensaje" });
      await expect(visor).toBeVisible();
      await expect
        .poll(() => visor.getByRole("img").evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 15_000 })
        .toBeGreaterThan(0);
      await page.keyboard.press("Escape");
      await expect(visor).toBeHidden();
    });
    await contexto.close();
  });
});
```

- [ ] **Step 2: Correrlas y verlas fallar**

Run: `npx vitest run --project unit tests/unit/cuenta-mensajes.test.ts`
Expected: FAIL al cargar, con `Failed to resolve import "@/app/(tienda)/cuenta/mensajes/page"`.

Run: `npx supabase status && PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/chat-clienta.encendido.spec.ts`
Expected: FAIL en el paso 1: no hay enlace «Mensajes» en el menú de la cuenta. Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`).

- [ ] **Step 3: El código mínimo**

En `saskesita/src/app/(tienda)/cuenta/_componentes/nav-lateral.tsx`, inmediatamente después del `];` que cierra `ITEMS`, agregar:

```ts

/** «Mensajes», segundo, solo con la tienda encendida (diseño 4.1). */
const MENSAJES: (typeof ITEMS)[number] = { href: "/cuenta/mensajes", icono: "mensaje", texto: "Mensajes" };
```

cambiar la línea `export function NavLateral() {` por:

```ts
export function NavLateral({ conMensajes = false }: { conMensajes?: boolean }) {
```

y la línea `      {ITEMS.map((item) => {` por:

```tsx
      {(conMensajes ? [ITEMS[0], MENSAJES, ...ITEMS.slice(1)] : ITEMS).map((item) => {
```

En `saskesita/src/app/(tienda)/cuenta/layout.tsx`, inmediatamente después de `import { obtenerMiCliente } from "@/lib/datos/cuenta";`, agregar:

```ts
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
```

cambiar la línea `  const cliente = await obtenerMiCliente();` por:

```ts
  const [cliente, config] = await Promise.all([obtenerMiCliente(), obtenerConfigCheckout()]);
```

y la línea `              <NavLateral />` por:

```tsx
              <NavLateral conMensajes={config.pedidoConfiableActivo} />
```

Crear `saskesita/src/app/(tienda)/cuenta/mensajes/page.tsx`:

```tsx
import type { Metadata } from "next";
import { Conversacion } from "@/components/chat/Conversacion";
import { leerChatClienta } from "@/lib/chat/leer";
import { esClaveBorrador, textoBorrador } from "@/lib/chat/reglas";
import type { PaginaClienta } from "@/lib/chat/tipos";
import { vistaDeClienta } from "@/lib/chat/vista";
import { enlaceWhatsApp } from "@/lib/contacto";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { leerMiPedido } from "@/lib/mi-pedido/leer";

export const metadata: Metadata = {
  title: "Mensajes · Saskesita",
};

const VACIA: PaginaClienta = { conversacion: null, mensajes: [], hay_anteriores: false };
const CAJA = "overflow-hidden rounded-[16px] border border-linea bg-white";
const CABEZA = "border-b border-linea bg-crema px-6 py-4";

/**
 * «Mi cuenta → Mensajes» (diseño 4.1 y 4.4; contrato 5.9): una conversación por cuenta. La protege el
 * layout de la cuenta (sin sesión, a /login). `?pedido=` se revisa con la sesión antes de marcarlo;
 * `?escribir=` solo acepta las claves de BORRADORES.
 */
export default async function MensajesPage({
  searchParams,
}: {
  searchParams: Promise<{ pedido?: string; escribir?: string }>;
}) {
  const [{ pedido, escribir }, config] = await Promise.all([searchParams, obtenerConfigCheckout()]);

  if (!config.pedidoConfiableActivo) {
    const wa = enlaceWhatsApp(config.contacto?.whatsapp ?? null);
    return (
      <section aria-labelledby="mensajes-titulo" className={CAJA}>
        <h1 id="mensajes-titulo" className={`${CABEZA} font-serif text-[22px] text-tinta`}>
          Mensajes
        </h1>
        <div className="px-6 py-5 text-[14px] text-tinta">
          <p>Muy pronto podrás escribirnos aquí. Mientras, escríbenos por WhatsApp.</p>
          {wa ? (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block font-semibold underline">
              Escribir por WhatsApp
            </a>
          ) : null}
        </div>
      </section>
    );
  }

  const [chat, revisado] = await Promise.all([
    leerChatClienta(null),
    typeof pedido === "string" && pedido !== "" ? leerMiPedido(pedido, { soloSesion: true }) : null,
  ]);
  const numero = revisado?.mi?.numero ?? null;
  // Con número nulo no llega { enCuenta: true }; null (la lectura falló) da la conversación vacía (D40).
  const pagina = chat && !("enCuenta" in chat) ? chat : VACIA;
  const borrador = esClaveBorrador(escribir) ? textoBorrador(escribir, numero) : null;

  return (
    <section aria-labelledby="mensajes-titulo" className={CAJA}>
      <div className={CABEZA}>
        <h1 id="mensajes-titulo" className="font-serif text-[22px] text-tinta">
          Mensajes con Saskesita
        </h1>
        {config.horario ? <p className="mt-1 text-[13px] text-gris">Contestamos {config.horario}</p> : null}
      </div>
      <div className="px-6 py-5">
        <Conversacion
          clave={{ lado: "clienta", numero: null }}
          inicial={vistaDeClienta(pagina, null)}
          pedidoInicial={numero}
          borrador={borrador}
        />
      </div>
    </section>
  );
}
```

- [ ] **Step 4: Correrlas y verlas pasar**

Run: `npx vitest run --project unit tests/unit/cuenta-mensajes.test.ts`
Expected: PASS, 7 pruebas.

Run: `npx tsc --noEmit && npx eslint "src/app/(tienda)/cuenta/mensajes/page.tsx" "src/app/(tienda)/cuenta/layout.tsx" "src/app/(tienda)/cuenta/_componentes/nav-lateral.tsx" tests/unit/cuenta-mensajes.test.ts tests/chat-clienta.encendido.spec.ts`
Expected: sin errores.

Run: `npx supabase status && PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/chat-clienta.encendido.spec.ts tests/chat-invitada.encendido.spec.ts`
Expected: PASS, 3 pruebas. Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`).

- [ ] **Step 5: Commit**

```bash
git add "saskesita/src/app/(tienda)/cuenta/mensajes/page.tsx" "saskesita/src/app/(tienda)/cuenta/layout.tsx" "saskesita/src/app/(tienda)/cuenta/_componentes/nav-lateral.tsx" saskesita/tests/unit/cuenta-mensajes.test.ts saskesita/tests/chat-clienta.encendido.spec.ts
git commit -m "$(cat <<'MSG'
feat(chat): «Mi cuenta → Mensajes» y su lugar en el menú

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```


---

### Task 8: De WhatsApp a mensaje en «Mi pedido», sus correos gemelos y los cuatro códigos

**Files:**
- Create: `saskesita/tests/unit/whatsapp-mi-pedido.test.ts`
- Modify: `saskesita/src/components/pedido/LoQueSigue.tsx`:
  - ancla 1, la línea `import { enlaceWhatsApp } from "@/lib/contacto";` (`:4`): el import de `hrefConBorrador` va inmediatamente antes;
  - ancla 2, la línea `const TEXTO_PASO: Record<PasoMiPedido, string> = {` (`:45`): `PAGO_NO_ACEPTADO_CON_CHAT` y `EnlaceEscribir` van inmediatamente antes (`TEXTO_PASO` no cambia);
  - ancla 3, en `ApartadoVencido`, las líneas `:201-207` (la frase «Si se te pasó…» y su enlace);
  - ancla 4, en `PreventaVencida`, las líneas `:292-296` (el bloque `{wa ? (` … `) : null}` que sigue a la frase «…escríbenos con él y lo revisamos.»);
  - ancla 5, en `BloquePago`, la constante `sinSubida` completa (`:404-415`);
  - ancla 6, en `BloquePago`, el bloque `{avisoWa ? (` … `) : null}` (`:433-442`);
  - ancla 7, la línea `            <p className={TEXTO}>Pídenos los datos bancarios por WhatsApp para completar tu pago.</p>` (`:474`);
  - ancla 8, en `BloquePago`, el bloque `{ayudaWa && !escribirVencido ? (` … `) : null}` (`:512-516`);
  - ancla 9, la línea `          : TEXTO_PASO[mi.paso]}` (`:539`);
  - ancla 10, la línea `        whatsapp={ctx.whatsapp}` (`:604`) de `<CancelarCompra>`: `chat={ctx.chat}` va inmediatamente después.
- Modify: `saskesita/src/components/pedido/CancelarCompra.tsx`:
  - ancla 1, la línea `import { enlaceWhatsApp } from "@/lib/contacto";` (`:5`): el import de `hrefConBorrador` va inmediatamente antes;
  - ancla 2, la línea `  whatsapp?: string | null;` (`:77`) de `Props`: `chat?` va inmediatamente después;
  - ancla 3, la línea `  whatsapp = null,` (`:174`) de `CancelarODevolver`: `chat = null,` va inmediatamente después;
  - ancla 4, las líneas `:183-190` (`wa` y `escribenos`);
  - ancla 5, el párrafo de `por_validar` (`:199-209`, de `          <p className="text-[13.5px] text-tinta">` a su `          </p>`).
- Modify: `saskesita/src/lib/avisos/plantillas/pago.ts`: `:104` (fila 1), `:233` (fila 4) y `:330` (fila 6) de 13.3. No se tocan `:218`, `:227`, `:289`, `:292`, `:360` ni `botonChat` (P5·T3; P3-6).
- Modify: `saskesita/src/lib/legales/textos-checkout.ts:58` (`REGRESO_SIN_COSTO`).
- Modify: `saskesita/src/lib/errores/codigos.ts:16`, `:97`, `:118` y `:119` (5.7).
- Modify: `saskesita/tests/unit/lo-que-sigue-pago.test.ts`: `:59-60`, `:94`, `:124`, `:130`, `:140`, `:144`, `:175`, `:223`, `:285`, `:322`, `:324`, `:334`, `:370-372`, `:417`, `:697`, `:703-704`, `:712`, `:757`, `:763` y `:769`.
- Modify: `saskesita/tests/unit/lo-que-sigue-acciones.test.ts`: `:434`, y un `describe` nuevo inmediatamente antes de la línea `describe("«Lo que sigue» · mixto atrasado y cargo del envío extra (A.1.1, F13)", () => {` (`:209`).
- Modify: `saskesita/tests/unit/plantillas-pago.test.ts`: `:107`, `:141`, `:244` y `:255` (fila 1); `:210`, `:223`, `:235` y `:332` (fila 4).
- Modify: `saskesita/tests/unit/plantillas-avisos.test.ts`: `:470` (fila 6) y `:742` (fila 8).
- Modify: `saskesita/tests/postventa-correos.encendido.spec.ts:525` y `:535`.
- Modify: `saskesita/tests/procesos-automaticos.encendido.spec.ts:226`.
- Modify: `saskesita/tests/compra-topes.dinero.spec.ts:14` (import), `:94`, `:117`, `:124-129`, `:144` y `:197`.

**Interfaces:**
- Consumes: `ContextoMiPedido.chat?` (T6), `hrefConBorrador` (T1), `VistaMiPedido` con `chat` (T6), `PaginaClienta` (5.8), los textos de 13.2, 13.3 (filas 1, 4, 6 y 8) y 5.7.
- Produces: `CancelarCompra` con la prop `chat?: { href: string } | null` (17.7); `LoQueSigue` con dos versiones (P3-1); los cuatro textos nuevos de 5.7; `REGRESO_SIN_COSTO` sin canal; `tests/unit/whatsapp-mi-pedido.test.ts`.

**Qué cambia y qué no (P3-1).** Con `ctx.chat`, cada invitación a escribir dice «un mensaje» y cada enlace va al chat, en la misma pestaña. Con `ctx.chat` nulo (tienda apagada o la lectura del chat falló), «Mi pedido» dice lo de hoy, letra por letra. Los correos tienen una sola versión, la nueva: con la tienda apagada no salen (diseño 13.3, «Cuándo salen»). Los gemelos de «Mi pedido» con el chat dicen la frase de su correo, letra por letra. Se quedan sin cambio:
- la frase de contra entrega «Te escribimos por WhatsApp para acordar la entrega.» (`LoQueSigue.tsx:330-331`, T&C 5.3);
- `SinAcceso` (`pedido/[numero]/page.tsx:20`), que no sabe de qué pedido es;
- `boton-pagar-mp.tsx:29` (Mercado Pago es fase 2);
- `INVENTARIO_INEXISTENTE`, `TELEFONO_REQUERIDO` y `CAMBIO_A_SALDO` (salen en el panel o al comprar).

Los cuatro códigos de 5.7 van sin canal: el mismo texto sale con la tienda encendida y apagada, y «Mi pedido» pone al lado el canal que toca.

- [ ] **Step 1: Las pruebas que fallan**

Crear `saskesita/tests/unit/whatsapp-mi-pedido.test.ts`:

```ts
/**
 * Diseño 13.1 y 13.2 (y 17.7): con el chat, «Mi pedido» ya no manda a WhatsApp. Ningún enlace wa.me, incluido
 * CancelarCompra; lo único que sigue nombrando WhatsApp es la entrega de contra entrega (LoQueSigue.tsx:331,
 * T&C 5.3). Con ctx.chat nulo (la lectura del chat falló o la tienda está apagada), todo sigue como hoy.
 * No ve el pie (lo pone el layout) ni el ticket (PortalImpresion lo monta en <body> después de hidratar).
 * Sin jsdom: HTML estático de VistaMiPedido, con los módulos de cliente y de servidor simulados.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock("@/lib/datos/acciones-mi-pedido", () => ({
  prepararSubidaAction: vi.fn(),
  confirmarSubidaAction: vi.fn(),
  rotarEnlaceAction: vi.fn(),
  olvidarDispositivoAction: vi.fn(),
  pedirCodigoConfirmacionAction: vi.fn(),
  elegirCompensacionAction: vi.fn(),
  reclamarCreditoAction: vi.fn(),
  solicitarCodigoCancelacionAction: vi.fn(),
  cancelarCompraAction: vi.fn(),
  solicitarDevolucionAction: vi.fn(),
  confirmarRecibidoAction: vi.fn(),
  pedirEnvioExistenciaAction: vi.fn(),
}));
vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/datos/acciones-pedido", () => ({ iniciarPagoMercadoPagoAction: vi.fn() }));
vi.mock("@/lib/datos/acciones-chat", () => ({
  leerMensajesAction: vi.fn(),
  enviarMensajeAction: vi.fn(),
  prepararFotoAction: vi.fn(),
  confirmarFotoAction: vi.fn(),
  marcarLeidaAction: vi.fn(),
}));

import { VistaMiPedido } from "@/components/pedido/VistaMiPedido";
import type { PaginaClienta } from "@/lib/chat/tipos";
import type { ConfigCheckout } from "@/lib/datos/config-publica";
import type { CancelarMiPedido, MiPedido, PagoMiPedido, RondaPrevia } from "@/lib/mi-pedido/tipos";

const VENCIO = "2020-01-01T18:00:00Z";
const TARDIO = "2099-01-08T18:00:00Z";

const config: ConfigCheckout = {
  tarifas: { estafeta: 200, fedex: 250, correos: 100 }, umbralEnvioGratis: 3000, mostrarAgotados: true, datosBancarios: null,
  contacto: { whatsapp: "+52 744 000 1234" }, proveedor: null, tiemposEntrega: null, tarifasDesde4: {},
  horario: "de lunes a viernes, de 10:00 a 18:00", mercadoPagoActivo: false, pedidoConfiableActivo: true,
  plazosPublicos: null, terminosVersionVigente: "1.0", preventaNoLiquidada: "saldo_a_favor",
  penaTope: "todo_lo_adelantado", legado: "saldo_a_favor",
} as ConfigCheckout;

const pagoBase: PagoMiPedido = {
  concepto: "completo", tipo: "transferencia_manual", monto: 1050, vence_en: "2099-01-01T18:00:00Z",
  puede_subir: true, motivo_no_subir: null, puede_reemplazar: false, intentos_restantes: 3,
  ronda: [], rondas_previas: [],
};

const base = {
  numero: "SK-01023", estado: "pendiente_pago", paso: "esperando_pago", tipo: "contado",
  metodo_pago: "transferencia_manual", creado_en: "2026-11-28T18:00:00Z", linea: [],
  renglones: [{
    id: "r1", producto_nombre: "Figura Sakura", variante_desc: null, cantidad: 1, precio_unitario: 850,
    es_preventa: false, anticipo_monto: 0, saldo_monto: 0, llegada_prometida: null, llegada_registrada_en: null,
    cancelado_en: null, cancelacion_causa: null, detalles_empaque: null,
  }],
  totales: { subtotal: 850, descuento: 0, envio: 200, total: 1050, saldo_aplicado: 0, pagado: 0, por_pagar_ahora: 1050 },
  pago: pagoBase,
  datos_bancarios: null,
  envio: { destinatario: "QA", calle: null, colonia: "Centro", ciudad: "Acapulco", cp: "39300",
           punto_entrega: null, paqueteria: "estafeta", guia: null, guia_existencia: null },
  cancelacion: null, compensaciones: [],
  cancelar: { puede_cancelar: false, solo_preventa: false, cancelar_hasta: null, devolucion: null },
  mixto_atrasado: null, terminos: { version: "1.0", aceptados_en: "2026-11-28T18:00:00Z" },
  contacto: { correo_enmascarado: "qa***@ejemplo.test", telefono_ultimos4: "0001", horario: null },
  por_sesion: false,
} as MiPedido;

const pagina: PaginaClienta = {
  conversacion: { id: "c1", estado: "abierta", sin_leer: 0, fotos_usadas: 0, clienta_escribio: false },
  mensajes: [],
  hay_anteriores: false,
};

const rechazos: RondaPrevia[] = [1, 2, 3].map((ronda) => ({
  ronda, estado: "rechazado", motivo_rechazo: "No se lee el monto.", revisado_en: "2026-12-01T18:00:00Z", faltante: null,
}));
/** Tres rechazos: la base ya no deja subir (LIMITE_COMPROBANTES). */
const sinIntentos = (extra: Partial<PagoMiPedido> = {}): PagoMiPedido => ({
  ...pagoBase, puede_subir: false, motivo_no_subir: "LIMITE_COMPROBANTES", intentos_restantes: 0,
  rondas_previas: rechazos, ...extra,
});
/** Lo de existencia ya salió: no se cancela en línea (CancelarCompra explica por qué y a dónde escribir). */
const sinBoton: CancelarMiPedido = {
  puede_cancelar: false, solo_preventa: false, cancelar_hasta: null, devolucion: null, existencia_enviada: true,
};

/** Cada lugar de «Mi pedido» que hoy ofrece WhatsApp (diseño 13.1 y 13.2), con lo que dice con el chat. */
const CASOS: [string, Partial<MiPedido>, string][] = [
  ["pago no aceptado (LoQueSigue :47)", { paso: "pago_no_aceptado" },
    "No pudimos aceptar tu pago. Escríbenos un mensaje y lo resolvemos contigo."],
  ["sin datos bancarios (LoQueSigue :474)", {},
    "Pídenos los datos bancarios con un mensaje para completar tu pago."],
  ["tercer rechazo (LoQueSigue :415)", { pago: sinIntentos() },
    "Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje antes del"],
  ["comprobante en revisión (LoQueSigue :416)", {
    estado: "por_validar", paso: "comprobante_recibido",
    pago: { ...pagoBase, puede_subir: false, ronda: [{ id: null, subido_en: "2026-12-01T18:00:00Z", estado: "en_revision", propio: false }] },
  }, "Avísale a la tienda con un mensaje"],
  ["cancelado sin poder subir (LoQueSigue :406)", {
    estado: "cancelado", paso: "cancelado", pago: sinIntentos({ vence_en: VENCIO }),
    cancelacion: { motivo: null, cancelado_en: "2099-01-01T18:30:00Z", origen: "plazo", tardio_hasta: TARDIO },
  }, "Si ya nos habías transferido, escríbenos un mensaje antes del"],
  ["contra entrega vencida (LoQueSigue :201)", {
    estado: "cancelado", paso: "cancelado", tipo: "contra_entrega", metodo_pago: "contra_entrega",
    pago: { ...pagoBase, tipo: "contra_entrega", puede_subir: false },
    cancelacion: {
      motivo: "Venció el apartado de 72 h de contra entrega", cancelado_en: "2099-01-01T18:30:00Z", origen: "plazo",
      tardio_hasta: TARDIO,
    },
  }, "Si se te pasó, escríbenos un mensaje antes del"],
  ["preventa vencida (LoQueSigue :246)", {
    estado: "cancelado", paso: "cancelado", tipo: "preventa", pago: null,
    preventa_vencida: {
      productos: ["Figura Sakura"], gracia_hasta: "2026-12-10T05:59:59Z", regla: "retener",
      pena_tope: "todo_lo_adelantado", adelantado: 500, minimo: 200,
    },
  }, "Escribir un mensaje"],
  ["no se cancela en línea (CancelarCompra :220)", { estado: "pagado", paso: "pago_verificado", pago: null, cancelar: sinBoton },
    "Para resolverlo, escríbenos un mensaje."],
  ["por_validar sin botón (CancelarCompra :197-210)", {
    estado: "por_validar", paso: "comprobante_recibido", pago: null, cancelar: sinBoton,
  }, "mientras revisamos un comprobante, escríbenos un mensaje."],
];

const vista = (mi: Partial<MiPedido>, conChat: boolean) =>
  renderToStaticMarkup(
    createElement(VistaMiPedido, {
      mi: { ...base, ...mi } as MiPedido,
      config,
      contexto: "enlace",
      haySesion: false,
      chat: conChat ? pagina : null,
    }),
  );
const texto = (h: string) => h.replace(/<[^>]+>/g, "");

describe("«Mi pedido» con el chat: sin WhatsApp (diseño 13.2)", () => {
  it.each(CASOS)("%s: dice «un mensaje», sin wa.me ni «WhatsApp»", (_, mi, frase) => {
    const h = vista(mi, true);
    expect(texto(h)).toContain(frase);
    expect(h).not.toContain("wa.me");
    expect(h).not.toContain("WhatsApp");
  });

  it("los enlaces al chat van a #mensajes de este pedido, en la misma pestaña", () => {
    const h = vista({ pago: sinIntentos() }, true);
    expect(h).toContain('<a href="/pedido/SK-01023#mensajes" class="underline">Escribir un mensaje</a>');
    const revision = vista(CASOS[3][1], true);
    expect(revision).toContain('href="/pedido/SK-01023?escribir=comprobante#mensajes"');
    const cancelar = vista(CASOS[7][1], true);
    expect(cancelar).toContain('href="/pedido/SK-01023?escribir=cancelar#mensajes"');
    for (const x of [h, revision, cancelar]) expect(x).not.toContain('target="_blank"');
  });

  it("un pedido de cuenta abierto con su enlace: los enlaces van a «Mi cuenta → Mensajes» (contrato 5.9)", () => {
    // ctx.chat de la rama enlace + { enCuenta: true } (VistaMiPedido): «underline» sola lo separa del enlace de la sección («font-semibold underline»).
    const enCuenta = (mi: Partial<MiPedido>) =>
      renderToStaticMarkup(
        createElement(VistaMiPedido, {
          mi: { ...base, ...mi } as MiPedido,
          config,
          contexto: "enlace",
          haySesion: false,
          chat: { enCuenta: true },
        }),
      );
    const h = enCuenta({ pago: sinIntentos() });
    expect(h).toContain('<a href="/cuenta/mensajes?pedido=SK-01023" class="underline">Escribir un mensaje</a>');
    expect(h).not.toContain('href="/pedido/SK-01023#mensajes"');
    expect(h).not.toContain("wa.me");
    const cancelar = enCuenta(CASOS[7][1]);
    expect(cancelar).toContain('href="/cuenta/mensajes?pedido=SK-01023&amp;escribir=cancelar"');
    expect(cancelar).not.toContain("wa.me");
  });

  it("contra entrega por pagar: lo único que sigue nombrando WhatsApp es acordar la entrega (T&C 5.3)", () => {
    const h = vista({
      paso: "pagas_al_recibir", tipo: "contra_entrega", metodo_pago: "contra_entrega",
      pago: { ...pagoBase, tipo: "contra_entrega", puede_subir: false },
    }, true);
    const t = texto(h);
    expect(t).toContain("Te escribimos por WhatsApp para acordar la entrega.");
    expect(t.match(/WhatsApp/g)).toHaveLength(1);
    expect(h).not.toContain("wa.me");
  });
});

describe("«Mi pedido» sin el chat (la lectura falló o la tienda está apagada): WhatsApp, como hoy", () => {
  it.each(CASOS)("%s: sigue con WhatsApp y no habla de mensajes", (_, mi) => {
    const h = vista(mi, false);
    expect(h).toContain("WhatsApp");
    expect(texto(h)).not.toContain("un mensaje");
    expect(h).not.toContain("#mensajes");
  });

  it("los enlaces siguen siendo los de wa.me, en otra pestaña", () => {
    const h = vista({ pago: sinIntentos() }, false);
    expect(h).toContain('href="https://wa.me/527440001234?text=');
    expect(h).toContain('target="_blank"');
    expect(texto(h)).toContain("Escribir por WhatsApp");
  });
});
```

En `saskesita/tests/unit/lo-que-sigue-pago.test.ts` (diseño 15.1; el `ctx` de hoy, sin `chat`, ya lo cubre `whatsapp-mi-pedido.test.ts`):

1. Líneas `:59-60` (`TERCER_RECHAZO`): en la segunda, `Escríbenos por WhatsApp antes del ${cuando}` pasa a `Escríbenos un mensaje antes del ${cuando}`.
2. Reemplazar la línea `:94`, `const ctx: ContextoMiPedido = { activo: true, whatsapp: WA, graciaDias: 3, haySesion: false };`, por:

```ts
/** Con la tienda encendida, «Mi pedido» lleva al chat (diseño 13.2). Sin él, WhatsApp: lo fija whatsapp-mi-pedido.test.ts. */
const CHAT = { href: "/pedido/SK-01023#mensajes" };
const ENLACE_CHAT = '<a href="/pedido/SK-01023#mensajes" class="underline">Escribir un mensaje</a>';
const ctx: ContextoMiPedido = { activo: true, whatsapp: WA, graciaDias: 3, haySesion: false, chat: CHAT };
```

3. Línea `:124`: el título `"sin intentos y antes de vencer: solo el motivo, y luego el texto legal del tercer rechazo con WhatsApp"` pasa a `"sin intentos y antes de vencer: solo el motivo, y luego el texto legal del tercer rechazo con el enlace al chat"`.
4. Líneas `:130`, `:223`, `:285` y `:324`, las cuatro `    expect(h).toContain("https://wa.me/527440001234?text=");`: cada una pasa a estas dos líneas:

```ts
    expect(h).toContain(ENLACE_CHAT);
    expect(h).not.toContain("wa.me");
```

5. Línea `:140`: `expect(h).not.toContain("Escríbenos por WhatsApp antes del");` pasa a `expect(h).not.toContain("Escríbenos un mensaje antes del");`.
6. Líneas `:144`, `:175` y `:712`, las tres `    expect(h).not.toContain("Escribir por WhatsApp");`: pasan a `    expect(h).not.toContain("Escribir un mensaje");`.
7. Líneas `:322`, `:334` y `:417`: `escríbenos por WhatsApp antes del ${fechaHoraCentro(TARDIO)} con tu comprobante:` pasa a `escríbenos un mensaje antes del ${fechaHoraCentro(TARDIO)} con una captura de tu comprobante:` (el resto de cada línea no cambia).
8. Líneas `:370-372`: en el comentario, `(la caja de WhatsApp)` pasa a `(la caja del mensaje)`; en la expresión, `/(Si ya nos habías transferido, escríbenos por WhatsApp[^<]*?)\s*<a /` pasa a `/(Si ya nos habías transferido, escríbenos un mensaje[^<]*?)\s*<a /`. `tercerRechazoMiPedido` (`:392-393`) no cambia: el enlace del chat también empieza con `<a `.
9. Línea `:697`: el título `"dice que venció el apartado y hasta cuándo escribir por WhatsApp, igual que su correo"` pasa a `"dice que venció el apartado y hasta cuándo escribir un mensaje, igual que su correo"`. Las líneas `:703-704` pasan a:

```ts
    expect(h).toContain(ENLACE_CHAT);
    expect(h).not.toContain("wa.me");
```

10. Línea `:757`: el título `"dice lo mismo que el correo: ni «tu pedido ya no vence» ni el botón de avisar por WhatsApp"` pasa a `"dice lo mismo que el correo: ni «tu pedido ya no vence» ni el botón de avisar a la tienda"`. La línea `:763` pasa a `    expect(h).not.toContain("Avísale a la tienda con un mensaje");`. La línea `:769` pasa a estas dos:

```ts
    expect(h).toContain("Avísale a la tienda con un mensaje");
    expect(h).toContain('href="/pedido/SK-01023?escribir=comprobante#mensajes"');
```

En `saskesita/tests/unit/lo-que-sigue-acciones.test.ts`:

1. Línea `:434`: `"Te escribimos por WhatsApp para regresarte tus piezas sin costo para ti."` pasa a `"Te escribimos para regresarte tus piezas sin costo para ti."`. Las de `:102-160` y `:691` no cambian: no pasan `chat` (diseño 17.7, «Sin `chat`»).
2. Inmediatamente antes de la línea `describe("«Lo que sigue» · mixto atrasado y cargo del envío extra (A.1.1, F13)", () => {`, agregar:

```ts
describe("CancelarCompra con el chat (diseño 17.7): «escríbenos un mensaje», sin WhatsApp", () => {
  const CHAT = { href: "/pedido/SK-01023#mensajes" };
  const BORRADOR = 'href="/pedido/SK-01023?escribir=cancelar#mensajes"';
  const sinBotonChat = (estado: EstadoPedido, extra: Partial<CancelarMiPedido> = {}) =>
    tarjeta({ estado, chat: CHAT, cancelar: cancelar({ puede_cancelar: false, existencia_enviada: true, ...extra }) });
  const texto = (h: string) => h.replace(/<[^>]+>/g, "");

  it("lo de existencia ya salió: «Para resolverlo, escríbenos un mensaje.», con el borrador de cancelar", () => {
    const h = sinBotonChat("pagado");
    expect(texto(h)).toContain(
      "Lo de existencia ya salió, así que por ahora no se puede cancelar en línea. Para resolverlo, escríbenos un mensaje.",
    );
    expect(h).toContain(BORRADOR);
    expect(h).not.toContain("wa.me");
    expect(h).not.toContain("WhatsApp");
    expect(h).not.toContain('target="_blank"');
  });

  it("en por_validar, la 8.2 con el chat (va al abogado), sin botón", () => {
    const h = sinBotonChat("por_validar");
    expect(texto(h)).toContain(
      "Si ya te enviamos lo de existencia, en línea solo puedes cancelar la preventa; mientras revisamos un comprobante, escríbenos un mensaje.",
    );
    expect(h).toContain(BORRADOR);
    expect(h).not.toContain("WhatsApp");
    expect(h).not.toContain("<button");
  });

  it("con el plazo para cancelar ya terminado: «Si tienes dudas, escríbenos un mensaje.»", () => {
    const h = sinBotonChat("preventa_anticipo", { cancelar_hasta: "2026-12-10T05:59:59Z" });
    expect(texto(h)).toContain("Si tienes dudas, escríbenos un mensaje.");
    expect(h).toContain(BORRADOR);
    expect(h).not.toContain("WhatsApp");
  });

  it("solo la preventa: «Si no quieres esas piezas, escríbenos un mensaje.»", () => {
    const h = tarjeta({ chat: CHAT, cancelar: cancelar({ existencia_enviada: true }) });
    expect(texto(h)).toContain("Si no quieres esas piezas, escríbenos un mensaje.");
    expect(h).toContain(BORRADOR);
    expect(h).not.toContain("wa.me");
  });

  it("desde la cuenta, el borrador va con &", () => {
    const h = tarjeta({
      estado: "pagado",
      chat: { href: "/cuenta/mensajes?pedido=SK-01023" },
      cancelar: cancelar({ puede_cancelar: false, existencia_enviada: true }),
    });
    expect(h).toContain('href="/cuenta/mensajes?pedido=SK-01023&amp;escribir=cancelar"');
  });
});
```

En `saskesita/tests/unit/plantillas-pago.test.ts`:
- Fila 1, líneas `:107`, `:141`, `:244` y `:255`: `Escríbenos por WhatsApp antes del` pasa a `Escríbenos un mensaje antes del`.
- Fila 4, líneas `:210`, `:223` y `:332`: `escríbenos por WhatsApp antes del ${fechaHora(TARDIO)} con tu comprobante:` pasa a `escríbenos un mensaje antes del ${fechaHora(TARDIO)} con una captura de tu comprobante:`.
- Fila 4, línea `:235`: `Si ya nos habías transferido, escríbenos por WhatsApp antes del ${fechaHora(TARDIO)}` pasa a `Si ya nos habías transferido, escríbenos un mensaje antes del ${fechaHora(TARDIO)}`.
- No se tocan `:188`, `:291`, `:399`, `:406`, `:460` ni `:464` (filas 2, 3 y 7: P5·T3).

En `saskesita/tests/unit/plantillas-avisos.test.ts`:
- Línea `:470`: `Si se te pasó, escríbenos por WhatsApp antes del` pasa a `Si se te pasó, escríbenos un mensaje antes del`.
- Línea `:742`: `const REGRESO = "Te escribimos por WhatsApp para regresarte tus piezas sin costo para ti.";` pasa a `const REGRESO = "Te escribimos para regresarte tus piezas sin costo para ti.";`.
- No se tocan `:773` ni `:1284-1294` (filas 9 y 5: P5·T3).

- [ ] **Step 2: Correrlas y verlas fallar**

Run: `npx vitest run --project unit tests/unit/whatsapp-mi-pedido.test.ts tests/unit/lo-que-sigue-pago.test.ts tests/unit/lo-que-sigue-acciones.test.ts tests/unit/plantillas-pago.test.ts tests/unit/plantillas-avisos.test.ts`
Expected: FAIL.
- `whatsapp-mi-pedido`: los 9 casos con el chat, «los enlaces al chat…» y «un pedido de cuenta abierto con su enlace…» fallan (todavía dicen WhatsApp). Pasan los 9 sin el chat, «los enlaces siguen siendo los de wa.me» y el de contra entrega.
- `lo-que-sigue-pago`: fallan las que esperan «un mensaje» o `ENLACE_CHAT`.
- `lo-que-sigue-acciones`: fallan `:434` y las 5 de «CancelarCompra con el chat»; `tsc` también marca la prop `chat` que `CancelarCompra` aún no tiene.
- `plantillas-pago` y `plantillas-avisos`: fallan las 10 líneas cambiadas.

- [ ] **Step 3: El código**

**`saskesita/src/components/pedido/LoQueSigue.tsx`.**

Ancla 1. Inmediatamente antes de `import { enlaceWhatsApp } from "@/lib/contacto";`:

```ts
import { hrefConBorrador } from "@/lib/chat/reglas";
```

Ancla 2. Inmediatamente antes de `const TEXTO_PASO: Record<PasoMiPedido, string> = {`:

```tsx
/** Diseño 13.2: con el chat, el paso del pago no aceptado invita a escribir un mensaje; sin él, `TEXTO_PASO`, como hoy. */
const PAGO_NO_ACEPTADO_CON_CHAT = "No pudimos aceptar tu pago. Escríbenos un mensaje y lo resolvemos contigo.";

/**
 * Diseño 13.2: «Escribir un mensaje» a la conversación de este pedido, en la misma pestaña. Sin el chat (tienda
 * apagada o la lectura falló), «Escribir por WhatsApp» como hoy; sin un WhatsApp real, nada.
 */
function EnlaceEscribir({ chat, wa }: { chat: ContextoMiPedido["chat"]; wa: string | null }) {
  if (chat)
    return (
      <a href={chat.href} className="underline">
        Escribir un mensaje
      </a>
    );
  return wa ? (
    <a href={wa} target="_blank" rel="noopener noreferrer" className="underline">
      Escribir por WhatsApp
    </a>
  ) : null;
}
```

Ancla 3 (`ApartadoVencido`). Reemplazar estas líneas:

```tsx
          {`Si se te pasó, escríbenos por WhatsApp antes del ${fechaHoraCentro(hasta)}: si las piezas siguen disponibles, coordinamos la entrega.`}{" "}
          {wa ? (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="underline">
              Escribir por WhatsApp
            </a>
          ) : null}
```

por:

```tsx
          {/* Diseño 13.3, fila 6: con el chat, la frase de su correo `cancelado_plazo`, letra por letra. */}
          {`Si se te pasó, escríbenos ${ctx.chat ? "un mensaje" : "por WhatsApp"} antes del ${fechaHoraCentro(hasta)}: si las piezas siguen disponibles, coordinamos la entrega.`}{" "}
          <EnlaceEscribir chat={ctx.chat} wa={wa} />
```

Ancla 4 (`PreventaVencida`). Reemplazar el bloque que sigue a la frase «…escríbenos con él y lo revisamos.»:

```tsx
          {wa ? (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="underline">
              Escribir por WhatsApp
            </a>
          ) : null}
```

por:

```tsx
          <EnlaceEscribir chat={ctx.chat} wa={wa} />
```

Ancla 5 (`BloquePago`). Reemplazar la constante `sinSubida` completa (de `  const sinSubida =` hasta la línea que termina en `tu pedido no se cancela hasta que lo resolvamos contigo.`;`) por:

```ts
  // Diseño 13.2 y 13.3 (filas 4 y 1): con el chat, la frase de su correo, letra por letra; sin él, WhatsApp como hoy.
  const porDonde = ctx.chat ? "un mensaje" : "por WhatsApp";
  const conQue = ctx.chat ? "una captura de tu comprobante" : "tu comprobante";
  const sinSubida =
    mi.estado === "cancelado"
      ? `Si ya nos habías transferido, escríbenos ${porDonde}${hasta ? ` antes del ${fechaHoraCentro(hasta)}` : ""} con ${conQue}: ${queSigue}`
      : escribirVencido && pago.vence_en
        ? `Tu plazo para escribirnos venció el ${fechaHoraCentro(pago.vence_en)}. Si nos escribiste antes, tu pedido no se cancela hasta que lo resolvamos contigo.`
        : finGraciaSaldo
          ? // B5 T12 (2): al saldo no lo protege la marca (D3): lo que la tienda sí hace (T&C 6.9).
            saldoSinSubida(fechaHoraCentro(finGraciaSaldo), mi.regla_no_liquidada)
          : vencido
            ? `Ya no puedes subir comprobantes desde el sitio. Escríbenos ${porDonde}.`
            : // Borrador legal §4.6, «Tercer rechazo» (T&C 4.5).
              `Ya no puedes subir comprobantes desde el sitio. Escríbenos ${porDonde}${hasta ? ` antes del ${fechaHoraCentro(hasta)}` : ""}; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.`;
```

Ancla 6 (`BloquePago`). Reemplazar:

```tsx
          {avisoWa ? (
            <a
              href={avisoWa}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-block rounded-full border border-rosa-vivo px-5 py-2 text-[13px] font-semibold text-rosa-vivo hover:bg-rosa-suave"
            >
              Avísale a la tienda por WhatsApp que ya lo subiste
            </a>
          ) : null}
```

por:

```tsx
          {ctx.chat ? (
            // Diseño 7.5 y 13.1 (fila 18): la caja empieza con «Ya subí mi comprobante.» (`BORRADORES.comprobante`).
            <a
              href={hrefConBorrador(ctx.chat.href, "comprobante")}
              className="mt-3 inline-block rounded-full border border-rosa-vivo px-5 py-2 text-[13px] font-semibold text-rosa-vivo hover:bg-rosa-suave"
            >
              Avísale a la tienda con un mensaje
            </a>
          ) : avisoWa ? (
            <a
              href={avisoWa}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-block rounded-full border border-rosa-vivo px-5 py-2 text-[13px] font-semibold text-rosa-vivo hover:bg-rosa-suave"
            >
              Avísale a la tienda por WhatsApp que ya lo subiste
            </a>
          ) : null}
```

Ancla 7. La línea `            <p className={TEXTO}>Pídenos los datos bancarios por WhatsApp para completar tu pago.</p>` pasa a:

```tsx
            <p className={TEXTO}>{`Pídenos los datos bancarios ${ctx.chat ? "con un mensaje" : "por WhatsApp"} para completar tu pago.`}</p>
```

(Va en una sola plantilla: con `{…}` sueltos, `renderToStaticMarkup` metería `<!-- -->` entre los pedazos.)

Ancla 8 (`BloquePago`). Reemplazar:

```tsx
          {ayudaWa && !escribirVencido ? (
            <a href={ayudaWa} target="_blank" rel="noopener noreferrer" className="underline">
              Escribir por WhatsApp
            </a>
          ) : null}
```

por:

```tsx
          {!escribirVencido ? <EnlaceEscribir chat={ctx.chat} wa={ayudaWa} /> : null}
```

Ancla 9. La línea `          : TEXTO_PASO[mi.paso]}` pasa a:

```tsx
          : mi.paso === "pago_no_aceptado" && ctx.chat
            ? PAGO_NO_ACEPTADO_CON_CHAT
            : TEXTO_PASO[mi.paso]}
```

Ancla 10. Inmediatamente después de `        whatsapp={ctx.whatsapp}` en `<CancelarCompra`:

```tsx
        chat={ctx.chat}
```

**`saskesita/src/components/pedido/CancelarCompra.tsx`.**

Ancla 1. Inmediatamente antes de `import { enlaceWhatsApp } from "@/lib/contacto";`:

```ts
import { hrefConBorrador } from "@/lib/chat/reglas";
```

Ancla 2. Inmediatamente después de `  whatsapp?: string | null;`:

```ts
  /** Diseño 17.7: con el chat, «escríbenos un mensaje» con el borrador de cancelar; nulo, WhatsApp como hoy. */
  chat?: { href: string } | null;
```

Ancla 3. Inmediatamente después de `  whatsapp = null,`:

```ts
  chat = null,
```

Ancla 4. Reemplazar:

```tsx
  const wa = enlaceWhatsApp(whatsapp, `Hola, necesito cancelar mi pedido ${numero}.`);
  const escribenos = wa ? (
    <a href={wa} target="_blank" rel="noopener noreferrer" className="underline">
      escríbenos por WhatsApp
    </a>
  ) : (
    "escríbenos"
  );
```

por:

```tsx
  // Diseño 17.7: con el chat no se arma el enlace de WhatsApp; la caja empieza con «Quiero cancelar mi pedido …».
  const wa = chat ? null : enlaceWhatsApp(whatsapp, `Hola, necesito cancelar mi pedido ${numero}.`);
  const escribenos = chat ? (
    <a href={hrefConBorrador(chat.href, "cancelar")} className="underline">
      escríbenos un mensaje
    </a>
  ) : wa ? (
    <a href={wa} target="_blank" rel="noopener noreferrer" className="underline">
      escríbenos por WhatsApp
    </a>
  ) : (
    "escríbenos"
  );
```

Ancla 5. Reemplazar el párrafo de `por_validar`:

```tsx
          <p className="text-[13.5px] text-tinta">
            Si ya te enviamos lo de existencia, en línea solo puedes cancelar la preventa; mientras revisamos un
            comprobante, escríbenos por{" "}
            {wa ? (
              <a href={wa} target="_blank" rel="noopener noreferrer" className="underline">
                WhatsApp
              </a>
            ) : (
              "WhatsApp"
            )}{" "}
            o correo.
          </p>
```

por:

```tsx
          chat ? (
            // Diseño 17.7 (va al abogado, T&C 8.2).
            <p className="text-[13.5px] text-tinta">
              Si ya te enviamos lo de existencia, en línea solo puedes cancelar la preventa; mientras revisamos un
              comprobante, {escribenos}.
            </p>
          ) : (
            <p className="text-[13.5px] text-tinta">
              Si ya te enviamos lo de existencia, en línea solo puedes cancelar la preventa; mientras revisamos un
              comprobante, escríbenos por{" "}
              {wa ? (
                <a href={wa} target="_blank" rel="noopener noreferrer" className="underline">
                  WhatsApp
                </a>
              ) : (
                "WhatsApp"
              )}{" "}
              o correo.
            </p>
          )
```

El comentario `// B5-bis T14: lo mismo que dice la 8.2 de los T&C.` de la línea de arriba se queda. «Si tienes dudas, …» (`:216`), «Para resolverlo, …» (`:220`) y «Si no quieres esas piezas, …» (`:276`) usan `escribenos` y cambian solos.

**`saskesita/src/lib/avisos/plantillas/pago.ts`** (13.3; los gemelos de arriba dicen lo mismo):
- Fila 1, línea `:104`: `` `Ya no puedes subir comprobantes desde el sitio. Escríbenos por WhatsApp antes del ${cuando}; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.`; `` pasa a `` `Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje antes del ${cuando}; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.`; ``.
- Fila 4, línea `:233`: `` `Si ya nos habías transferido, escríbenos por WhatsApp antes del ${hasta} con tu comprobante: ${queSigueTardio(r.pedido?.cancelado_origen)}`, `` pasa a `` `Si ya nos habías transferido, escríbenos un mensaje antes del ${hasta} con una captura de tu comprobante: ${queSigueTardio(r.pedido?.cancelado_origen)}`, ``.
- Fila 6, línea `:330`: `` `Si se te pasó, escríbenos por WhatsApp antes del ${fechaHora(tardio)}: si las piezas siguen disponibles, coordinamos la entrega.`, `` pasa a `` `Si se te pasó, escríbenos un mensaje antes del ${fechaHora(tardio)}: si las piezas siguen disponibles, coordinamos la entrega.`, ``.

**`saskesita/src/lib/legales/textos-checkout.ts:58`** (13.3, fila 8; sin canal):

```ts
export const REGRESO_SIN_COSTO = "Te escribimos para regresarte tus piezas sin costo para ti.";
```

**`saskesita/src/lib/errores/codigos.ts`** (5.7, literal):

| Línea | Hoy | Nueva |
|---|---|---|
| `:16` | `    "Ya no puedes subir más comprobantes desde el sitio. Escríbenos por WhatsApp.",` | `    "Ya no puedes subir más comprobantes desde el sitio. Escríbenos y lo resolvemos contigo.",` |
| `:97` | `    "Por ahora no podemos recibir archivos; envíanos tu comprobante por WhatsApp.",` | `    "Por ahora no podemos recibir archivos. Escríbenos y lo resolvemos contigo.",` |
| `:118` | `    "En línea puedes cancelar todo el pedido o solo la preventa. Para otras piezas, escríbenos por WhatsApp.",` | `    "En línea puedes cancelar todo el pedido o solo la preventa. Para otras piezas, escríbenos.",` |
| `:119` | `  FUERA_DE_PLAZO: "El plazo para hacer esto ya terminó. Escríbenos por WhatsApp.",` | `  FUERA_DE_PLAZO: "El plazo para hacer esto ya terminó. Escríbenos y lo revisamos.",` |

**Las E2E que leen esos textos.**

`saskesita/tests/postventa-correos.encendido.spec.ts`:
- `:525`: `expect(texto).toContain("Te escribimos por WhatsApp para regresarte tus piezas sin costo para ti.");` pasa a `expect(texto).toContain("Te escribimos para regresarte tus piezas sin costo para ti.");`.
- `:535`: `"No pudimos aceptar tu devolución porque las piezas llegaron sin su empaque original. Te escribimos por WhatsApp para regresarte tus piezas sin costo para ti.",` pasa a `"No pudimos aceptar tu devolución porque las piezas llegaron sin su empaque original. Te escribimos para regresarte tus piezas sin costo para ti.",`.

`saskesita/tests/procesos-automaticos.encendido.spec.ts:226` (la tienda está encendida y la página es la del enlace, así que `ctx.chat` existe): `` `Si se te pasó, escríbenos por WhatsApp antes del ${enCentro(avisos[0].tardio_hasta)}: si las piezas siguen disponibles, coordinamos la entrega.`, `` pasa a `` `Si se te pasó, escríbenos un mensaje antes del ${enCentro(avisos[0].tardio_hasta)}: si las piezas siguen disponibles, coordinamos la entrega.`, ``.

`saskesita/tests/compra-topes.dinero.spec.ts`. El proyecto `dinero` corre con la tienda apagada (sin chat: WhatsApp) y, con `TIENDA_ENCENDIDA=1`, encendida (con chat). Los códigos cambian en los dos casos; los textos de «Mi pedido», según el caso:
- `:14`: `import { credencialesPresentes } from "./helpers/entorno";` pasa a `import { credencialesPresentes, TIENDA_ENCENDIDA } from "./helpers/entorno";`.
- `:94`: `hasText: "Ya no puedes subir más comprobantes desde el sitio. Escríbenos por WhatsApp."` pasa a `hasText: "Ya no puedes subir más comprobantes desde el sitio. Escríbenos y lo resolvemos contigo."`.
- `:117` y `:144`: `` `Ya no puedes subir comprobantes desde el sitio. Escríbenos por WhatsApp antes del ${enCentro(vence)}; `` pasa a `` `Ya no puedes subir comprobantes desde el sitio. Escríbenos ${TIENDA_ENCENDIDA ? "un mensaje" : "por WhatsApp"} antes del ${enCentro(vence)}; `` (el resto de cada línea no cambia).
- `:124-129`: reemplazar

```ts
    const digitos = (whatsapp ?? "").replace(/\D/g, "");
    const ayuda = caja.getByRole("link", { name: "Escribir por WhatsApp" });
    if (digitos && digitos !== "527440000000") {
      await expect(ayuda).toHaveAttribute("href", new RegExp(`^https://wa\\.me/${digitos}\\?text=`));
    } else {
      await expect(ayuda).toHaveCount(0);
    }
```

por:

```ts
    const digitos = (whatsapp ?? "").replace(/\D/g, "");
    const ayuda = caja.getByRole("link", { name: "Escribir por WhatsApp" });
    if (TIENDA_ENCENDIDA) {
      // Diseño 13.2: con la tienda encendida, «Mi pedido» lleva al chat, no a WhatsApp.
      await expect(caja.getByRole("link", { name: "Escribir un mensaje" })).toHaveAttribute(
        "href",
        `/pedido/${p.numero}#mensajes`,
      );
      await expect(ayuda).toHaveCount(0);
    } else if (digitos && digitos !== "527440000000") {
      await expect(ayuda).toHaveAttribute("href", new RegExp(`^https://wa\\.me/${digitos}\\?text=`));
    } else {
      await expect(ayuda).toHaveCount(0);
    }
```

  (La línea del comentario de arriba, `// Con el WhatsApp de la tienda configurado, el enlace para escribir (no con el de relleno).`, se queda.)
- `:197`: `.filter({ hasText: "Por ahora no podemos recibir archivos; envíanos tu comprobante por WhatsApp." }),` pasa a `.filter({ hasText: "Por ahora no podemos recibir archivos. Escríbenos y lo resolvemos contigo." }),`.

- [ ] **Step 4: Correrlas y verlas pasar**

Run: `npx vitest run --project unit tests/unit/whatsapp-mi-pedido.test.ts tests/unit/lo-que-sigue-pago.test.ts tests/unit/lo-que-sigue-acciones.test.ts tests/unit/plantillas-pago.test.ts tests/unit/plantillas-avisos.test.ts tests/unit/mi-pedido-chat.test.ts tests/unit/mi-pedido-vista.test.ts tests/unit/errores-codigos.test.ts`
Expected: PASS (`whatsapp-mi-pedido`: 22 pruebas).

Run: `npx vitest run --project integracion tests/integracion/preventa-revertir-pena.test.ts`
Expected: PASS (su `ctx` no trae `chat`: sigue con WhatsApp; su `:445` es la fila 2, de P5·T3).

Run: `npx tsc --noEmit && npx eslint src/components/pedido/LoQueSigue.tsx src/components/pedido/CancelarCompra.tsx src/lib/avisos/plantillas/pago.ts src/lib/legales/textos-checkout.ts src/lib/errores/codigos.ts tests/unit/whatsapp-mi-pedido.test.ts tests/unit/lo-que-sigue-pago.test.ts tests/unit/lo-que-sigue-acciones.test.ts tests/compra-topes.dinero.spec.ts`
Expected: sin errores.

Run: `npx supabase status && PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/procesos-automaticos.encendido.spec.ts tests/postventa-correos.encendido.spec.ts`
Expected: PASS. Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`).

Run: `npx playwright test -c playwright.fase7a.config.ts --project dinero --workers 1 tests/compra-topes.dinero.spec.ts`
Expected: PASS (tienda apagada: WhatsApp).

Run: `PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= TIENDA_ENCENDIDA=1 npx playwright test -c playwright.fase7a.config.ts --project dinero --workers 1 tests/compra-topes.dinero.spec.ts`
Expected: PASS (tienda encendida: «Escribir un mensaje»). Sin `PRUEBA_ENCENDIDO=1`, `CRON_SECRET` y `RESEND_API_KEY=` vacía, el globalSetup (`tests/global-encendida.ts`) se niega con «No se encendió nada.». El `globalTeardown` (`tests/global-encendida-fin.ts`) deja la tienda como estaba.

- [ ] **Step 5: Commit**

```bash
git add saskesita/src/components/pedido/LoQueSigue.tsx saskesita/src/components/pedido/CancelarCompra.tsx saskesita/src/lib/avisos/plantillas/pago.ts saskesita/src/lib/legales/textos-checkout.ts saskesita/src/lib/errores/codigos.ts saskesita/tests/unit/whatsapp-mi-pedido.test.ts saskesita/tests/unit/lo-que-sigue-pago.test.ts saskesita/tests/unit/lo-que-sigue-acciones.test.ts saskesita/tests/unit/plantillas-pago.test.ts saskesita/tests/unit/plantillas-avisos.test.ts saskesita/tests/postventa-correos.encendido.spec.ts saskesita/tests/procesos-automaticos.encendido.spec.ts saskesita/tests/compra-topes.dinero.spec.ts
git commit -m "$(cat <<'MSG'
feat(chat): «Mi pedido» invita a escribir un mensaje en lugar de WhatsApp

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

---

### Task 9: El chat desde un iPhone: foto grande sin GPS, HEIC y el dedo

**Files:**
- Modify: `saskesita/tests/helpers/imagenes.ts`: `imagenDeRuido`, `conExifGps` y `tieneExif` van al final del archivo, después de `dimensionesJpeg`; el comentario de cabecera suma sus tres renglones.
- Modify: `saskesita/tests/subida-celular.encendido-movil.spec.ts`:
  - se borra la línea `import type { Page } from "@playwright/test";` (`:13`);
  - la línea `import { dimensionesJpeg } from "./helpers/imagenes";` (`:19`) pasa a `import { dimensionesJpeg, imagenDeRuido } from "./helpers/imagenes";`;
  - se borran el comentario y la función `imagenDeRuido` (`:27-57`, de `/**` «Una imagen de ruido gris…» hasta el `}` que la cierra, con la línea en blanco de después).
- Create: `saskesita/tests/unit/imagenes-exif.test.ts`
- Create: `saskesita/tests/chat-movil.encendido-movil.spec.ts`

**Interfaces:**
- Consumes: `seccionMensajes` y `conversacionDe` (T6); `borrarFotosChatDePrueba` (5.12, P1); `admin` (`tests/helpers/clientes.ts`); `pedidoConToken` y `consultaPg` (`tests/helpers/pedido-confiable.ts`); el proyecto `encendido-movil` (iPhone 13, WebKit, `playwright.config.ts:152-156`); `CHAT_FOTO_INVALIDA` (5.7); `reducir(…, { siempre: true })` (T2) a través de la caja (T5).
- Produces: `imagenDeRuido`, `conExifGps` y `tieneExif` en `tests/helpers/imagenes.ts` (5.12); `tests/chat-movil.encendido-movil.spec.ts` con su `test.describe` principal.

- [ ] **Step 1: Las pruebas que fallan**

Crear `saskesita/tests/unit/imagenes-exif.test.ts`:

```ts
/**
 * P3·T9 · Los ayudantes de Exif de tests/helpers/imagenes.ts: `conExifGps` agrega un APP1 «Exif» con GPS
 * a un JPEG y `tieneExif` lo encuentra. La E2E del celular los usa para comprobar que la foto del chat
 * llega sin datos GPS (diseño 8 y 15.2-4).
 */
import { describe, expect, it } from "vitest";
import { conExifGps, dimensionesJpeg, tieneExif } from "../helpers/imagenes";

/** El JPEG más chico que lee dimensionesJpeg: SOI, SOF0 de 3×2 y EOI. */
const JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x02, 0x00, 0x03, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9,
]);

/** Un APP1 de XMP (no Exif) después de SOI. */
const conXmp = (jpeg: Buffer) => {
  const cuerpo = Buffer.from("http://ns.adobe.com/xap/1.0/\0<x/>", "latin1");
  const cabeza = Buffer.from([0xff, 0xe1, 0, 0]);
  cabeza.writeUInt16BE(cuerpo.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), cabeza, cuerpo, jpeg.subarray(2)]);
};

describe("conExifGps y tieneExif", () => {
  it("un JPEG sin metadatos no tiene Exif", () => {
    expect(tieneExif(JPEG)).toBe(false);
  });

  it("conExifGps pone un APP1 «Exif» justo después de SOI, con el puntero al IFD de GPS", () => {
    const con = conExifGps(JPEG);
    expect([...con.subarray(0, 4)]).toEqual([0xff, 0xd8, 0xff, 0xe1]);
    expect(con.subarray(6, 12).toString("latin1")).toBe("Exif\0\0");
    expect(con.length).toBe(JPEG.length + 4 + 6 + 128);
    expect(con.includes(Buffer.from([0x88, 0x25]))).toBe(true);
    expect(tieneExif(con)).toBe(true);
  });

  it("la imagen no cambia: mismas dimensiones y los mismos bytes después del APP1", () => {
    const con = conExifGps(JPEG);
    expect(dimensionesJpeg(con)).toEqual({ ancho: 3, alto: 2 });
    expect(con.subarray(con.length - (JPEG.length - 2)).equals(JPEG.subarray(2))).toBe(true);
  });

  it("un APP1 que no es Exif (XMP) no cuenta", () => {
    expect(tieneExif(conXmp(JPEG))).toBe(false);
  });

  it("lo que no es JPEG lanza", () => {
    expect(() => tieneExif(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toThrow("no es un JPEG");
    expect(() => conExifGps(Buffer.from("hola"))).toThrow("no es un JPEG");
  });
});
```

Crear `saskesita/tests/chat-movil.encendido-movil.spec.ts`:

```ts
/**
 * P3·T9 · Diseño 15.2-4: el chat desde Safari de iPhone (WebKit, iPhone 13) con la tienda encendida, en
 * «Mi pedido» por enlace, como tests/subida-celular.encendido-movil.spec.ts:1-11:
 *  - un archivo HEIC que el navegador no abre da CHAT_FOTO_INVALIDA, sin tocar la base;
 *  - una foto de 4032×3024 de más de 5 MB, con GPS, se manda sola (sin texto), reducida a 2000 px y sin Exif;
 *  - la caja y el visor se usan con el dedo, sin scroll horizontal, y la sección pasa axe.
 *  - al recargar con mensajes ya pintados, la página hidrata sin errores (Safari formatea la hora del `<time>`
 *    distinto que el servidor; Burbuja lleva `suppressHydrationWarning`).
 * Corre solo, con la tienda encendida en la base LOCAL:
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project encendido-movil --workers 1 tests/chat-movil.encendido-movil.spec.ts
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba } from "./helpers/acceso";
import { borrarFotosChatDePrueba } from "./helpers/chat";
import { conversacionDe, seccionMensajes } from "./helpers/chat-e2e";
import { admin } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";
import { conExifGps, dimensionesJpeg, imagenDeRuido, tieneExif } from "./helpers/imagenes";
import { consultaPg, pedidoConToken } from "./helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });

const MB = 1024 * 1024;
const FOTO_INVALIDA = "Esa foto no se pudo leer. Prueba con otra o con una captura de pantalla.";

/** «Agregar fotos» con el dedo: el selector del sistema se abre y se le dan los archivos (sin `capture`, P3-7). */
async function elegirConElDedo(page: Page, seccion: Locator, archivo: { name: string; mimeType: string; buffer: Buffer }) {
  const [selector] = await Promise.all([
    page.waitForEvent("filechooser"),
    seccion.getByRole("button", { name: "Agregar fotos" }).tap(),
  ]);
  expect(selector.isMultiple()).toBe(true);
  await selector.setFiles(archivo);
}

/** Sin scroll horizontal: la página cabe en la pantalla del iPhone. */
async function sinScrollHorizontal(page: Page) {
  const { ancho, vista } = await page.evaluate(() => ({
    ancho: document.documentElement.scrollWidth,
    vista: window.innerWidth,
  }));
  expect(ancho).toBeLessThanOrEqual(vista);
}

const conversaciones: string[] = [];

test.describe("E2E · el chat desde un iPhone con la tienda encendida (15.2-4)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );

  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
  });
  test.afterAll(async () => {
    await apagarTienda();
    // Lo que subió el navegador no lo anotó `subirFotoClienta`: se borra aquí por su ruta, antes de que
    // `limpiarTodo` (→ `limpiarPorMarca`, que también limpia el depósito `mensajes`; 5.12) borre las filas.
    const subidas = await consultaPg<{ ruta: string }>(
      "select ruta from public.mensajes_fotos where conversacion_id = any($1::uuid[])",
      [conversaciones],
    );
    await borrarFotosChatDePrueba(subidas.map((f) => f.ruta));
    await limpiarTodo();
  });

  test("HEIC no entra; la foto grande con GPS sale sola, a 2000 px y sin Exif; caja y visor con el dedo", async ({
    page,
    browserName,
  }) => {
    test.setTimeout(150_000);
    expect(browserName).toBe("webkit");
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });

    const p = await pedidoConToken();
    await page.goto(`/p/${p.token}`);
    await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
    const seccion = seccionMensajes(page);
    const registro = seccion.getByRole("log");
    const fotosDelPedido = async () => {
      const [f] = await consultaPg<{ n: number }>(
        `select count(*)::int as n from public.mensajes_fotos f
           join public.conversaciones c on c.id = f.conversacion_id
          where c.pedido_id = $1`,
        [p.id],
      );
      return f.n;
    };

    await test.step("1. «Mensajes con la tienda» cabe en la pantalla y pasa axe", async () => {
      await expect(seccion.getByText("Todavía no hay mensajes. ¿En qué te ayudamos?")).toBeVisible();
      await sinScrollHorizontal(page);
      const axe = await new AxeBuilder({ page }).include("#mensajes").withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    });

    await test.step("2. Un HEIC que el navegador no abre da CHAT_FOTO_INVALIDA, sin tocar la base", async () => {
      await elegirConElDedo(page, seccion, {
        name: "IMG_0001.HEIC",
        mimeType: "image/heic",
        buffer: Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypheic"), Buffer.alloc(1024)]),
      });
      await expect(seccion.getByText(FOTO_INVALIDA)).toBeVisible({ timeout: 15_000 });
      await expect(seccion.getByRole("button", { name: "Enviar" })).toBeDisabled();
      expect(await fotosDelPedido()).toBe(0);
      await seccion.getByRole("button", { name: "Quitar la foto 1" }).tap();
      await expect(seccion.getByText(FOTO_INVALIDA)).toHaveCount(0);
    });

    await test.step("3. Una foto de 4032×3024 de más de 5 MB, con GPS, se manda sola, sin texto", async () => {
      const foto = conExifGps(await imagenDeRuido(page, 4032, 3024, "image/jpeg", 0.6));
      expect(foto.length, "la foto de prueba debe pesar más de 5 MB").toBeGreaterThan(5 * MB);
      expect(dimensionesJpeg(foto)).toEqual({ ancho: 4032, alto: 3024 });
      expect(tieneExif(foto), "la foto de prueba lleva GPS").toBe(true);

      await elegirConElDedo(page, seccion, { name: "IMG_0002.JPG", mimeType: "image/jpeg", buffer: foto });
      await expect(seccion.getByText("Lista", { exact: true })).toBeVisible({ timeout: 30_000 });
      await expect(seccion.getByRole("textbox", { name: "Tu mensaje" })).toHaveValue("");
      const enviar = seccion.getByRole("button", { name: "Enviar" });
      await expect(enviar).toBeEnabled();
      await enviar.tap();
      await expect(seccion.getByText("Lista", { exact: true })).toHaveCount(0, { timeout: 15_000 });
      await expect(registro.getByText("1 foto", { exact: true })).toHaveCount(1);
    });

    const conversacionId = await conversacionDe({ pedidoId: p.id });
    expect(conversacionId, "la conversación es del pedido").not.toBeNull();
    conversaciones.push(conversacionId!);

    await test.step("4. En el depósito: JPEG de 2000×1500, sin Exif, del tamaño que dice la base", async () => {
      const filas = await consultaPg<{ texto: string; mime: string; ruta: string; tamano_bytes: number }>(
        `select m.texto, f.mime, f.ruta, f.tamano_bytes
           from public.mensajes m join public.mensajes_fotos f on f.mensaje_id = m.id
          where m.conversacion_id = $1`,
        [conversacionId],
      );
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({ texto: "", mime: "image/jpeg" });
      expect(filas[0].tamano_bytes).toBeLessThanOrEqual(5 * MB);

      const { data, error } = await admin().storage.from("mensajes").download(filas[0].ruta);
      expect(error).toBeNull();
      const guardado = new Uint8Array(await data!.arrayBuffer());
      expect(guardado.length).toBe(filas[0].tamano_bytes);
      expect(dimensionesJpeg(guardado)).toEqual({ ancho: 2000, alto: 1500 });
      expect(tieneExif(guardado), "la foto guardada no lleva Exif (ni GPS)").toBe(false);
    });

    await test.step("5. El visor abre la foto con el dedo y «Cerrar» lo cierra", async () => {
      await registro.getByRole("button", { name: "Foto 1 de 1" }).tap();
      const visor = page.getByRole("dialog", { name: "Foto del mensaje" });
      await expect(visor).toBeVisible();
      await expect
        .poll(() => visor.getByRole("img").evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 15_000 })
        .toBeGreaterThan(0);
      await sinScrollHorizontal(page);
      await visor.getByRole("button", { name: "Cerrar" }).tap();
      await expect(visor).toBeHidden();
    });

    await test.step("6. La caja con el dedo: escribe y manda un texto", async () => {
      const caja = seccion.getByRole("textbox", { name: "Tu mensaje" });
      await caja.tap();
      await page.keyboard.type("¿Ya la vieron?");
      await seccion.getByRole("button", { name: "Enviar" }).tap();
      await expect(caja).toHaveValue("", { timeout: 15_000 });
      await expect(registro.getByText("¿Ya la vieron?")).toBeVisible();
      await sinScrollHorizontal(page);
    });

    await test.step("7. Al recargar con mensajes ya pintados, la página hidrata sin errores en la consola", async () => {
      const errores: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") errores.push(m.text());
      });
      page.on("pageerror", (e) => errores.push(`${e.name}: ${e.message}`));
      await page.reload();
      await expect(registro.getByText("¿Ya la vieron?")).toBeVisible();
      await expect(registro.getByText("1 foto", { exact: true })).toHaveCount(1);
      await expect(registro.locator("time")).toHaveCount(2);
      // El visor solo abre con la página ya hidratada: para entonces React ya reportó cualquier desajuste.
      await registro.getByRole("button", { name: "Foto 1 de 1" }).tap();
      const visor = page.getByRole("dialog", { name: "Foto del mensaje" });
      await expect(visor).toBeVisible();
      await visor.getByRole("button", { name: "Cerrar" }).tap();
      await expect(visor).toBeHidden();
      expect(errores.filter((e) => /hydrat|#418|#425/i.test(e))).toEqual([]);
    });
  });
});
```

- [ ] **Step 2: Correrlas y verlas fallar**

Run: `npx vitest run --project unit tests/unit/imagenes-exif.test.ts`
Expected: FAIL, las 5 pruebas, con `TypeError: … is not a function`: `conExifGps` y `tieneExif` todavía no existen en `tests/helpers/imagenes.ts` (vitest no revisa tipos al correr).

Run: `npx supabase status && PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido-movil --workers 1 tests/chat-movil.encendido-movil.spec.ts`
Expected: FAIL en el paso 3, con `TypeError: … is not a function`: `imagenDeRuido` todavía no se exporta de `./helpers/imagenes` (Playwright transpila sin revisar tipos). Los pasos 1 y 2 ya pasan con lo de T5 y T6. Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`).

- [ ] **Step 3: El código**

En `saskesita/tests/helpers/imagenes.ts`:

1. El comentario de cabecera queda así (reemplaza las líneas `:1-6`):

```ts
/**
 * Ayudantes de imágenes para las pruebas (B3 T14; P3·T9 del chat).
 *
 * - `dimensionesJpeg(bytes)`: ancho y alto de un JPEG, leídos de su marcador
 *   SOF0 (línea base) o SOF2 (progresivo), sin decodificar la imagen.
 * - `imagenDeRuido(page, …)`: una foto de ruido hecha con canvas en la página.
 * - `conExifGps(jpeg)`: el mismo JPEG con un APP1 «Exif» con coordenadas GPS.
 * - `tieneExif(bytes)`: si el JPEG trae un APP1 «Exif».
 */
import type { Page } from "@playwright/test";
```

2. Al final del archivo, después del `}` que cierra `dimensionesJpeg`, agregar:

```ts

/**
 * Movida tal cual de tests/subida-celular.encendido-movil.spec.ts (que ahora la importa de aquí).
 * Una imagen de ruido gris hecha con canvas en la página: el ruido no se comprime, así que pesa como una
 * foto real del carrete. Los bytes pasan a Node en base64.
 */
export async function imagenDeRuido(page: Page, ancho: number, alto: number, mime: string, calidad: number) {
  const base64 = await page.evaluate(
    async ([w, h, tipo, q]) => {
      const lienzo = document.createElement("canvas");
      lienzo.width = w;
      lienzo.height = h;
      const ctx = lienzo.getContext("2d")!;
      const img = ctx.createImageData(w, h);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.random() * 255;
        img.data[i] = v;
        img.data[i + 1] = v;
        img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      const blob = await new Promise<Blob | null>((r) => lienzo.toBlob(r, tipo, q));
      const bytes = new Uint8Array(await blob!.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(bin);
    },
    [ancho, alto, mime, calidad] as const,
  );
  return Buffer.from(base64, "base64");
}

/** Una entrada de IFD de TIFF (big endian): etiqueta, tipo, cuenta y valor (o desplazamiento). */
function entradaIfd(b: Buffer, en: number, etiqueta: number, tipo: number, cuenta: number, valor: number) {
  b.writeUInt16BE(etiqueta, en);
  b.writeUInt16BE(tipo, en + 2);
  b.writeUInt32BE(cuenta, en + 4);
  b.writeUInt32BE(valor, en + 8);
}

/**
 * El mismo JPEG con un APP1 «Exif» justo después de SOI. El TIFF (128 bytes, big endian) lleva un IFD0 con
 * una sola entrada, el puntero al IFD de GPS (0x8825), y el IFD de GPS con la latitud 16° 51' N y la
 * longitud 99° 53' W (Acapulco).
 */
export function conExifGps(jpeg: Buffer): Buffer {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error("conExifGps: no es un JPEG");
  const tiff = Buffer.alloc(128);
  tiff.write("MM", 0, "latin1");
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);
  // IFD0 (en 8): una entrada y el fin de la cadena de IFD.
  tiff.writeUInt16BE(1, 8);
  entradaIfd(tiff, 10, 0x8825, 4, 1, 26);
  tiff.writeUInt32BE(0, 22);
  // IFD de GPS (en 26): cuatro entradas y el fin.
  tiff.writeUInt16BE(4, 26);
  entradaIfd(tiff, 28, 0x0001, 2, 2, 0);
  tiff.write("N\0", 36, "latin1");
  entradaIfd(tiff, 40, 0x0002, 5, 3, 80);
  entradaIfd(tiff, 52, 0x0003, 2, 2, 0);
  tiff.write("W\0", 60, "latin1");
  entradaIfd(tiff, 64, 0x0004, 5, 3, 104);
  tiff.writeUInt32BE(0, 76);
  // Los racionales: grados, minutos y segundos.
  [16, 1, 51, 1, 0, 1].forEach((v, i) => tiff.writeUInt32BE(v, 80 + i * 4));
  [99, 1, 53, 1, 0, 1].forEach((v, i) => tiff.writeUInt32BE(v, 104 + i * 4));
  const cuerpo = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const cabeza = Buffer.from([0xff, 0xe1, 0, 0]);
  cabeza.writeUInt16BE(cuerpo.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), cabeza, cuerpo, jpeg.subarray(2)]);
}

/** Si el JPEG trae un APP1 «Exif» antes de que empiece la imagen (SOS). */
export function tieneExif(bytes: Uint8Array): boolean {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error("tieneExif: no es un JPEG");
  const lee16 = (i: number) => (bytes[i] << 8) | bytes[i + 1];
  const EXIF = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00];
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) return false;
    const marcador = bytes[i + 1];
    if (marcador === 0xff) {
      i += 1; // relleno entre marcadores
      continue;
    }
    if (marcador === 0xda || marcador === 0xd9) return false; // empieza la imagen (o termina): ya no hay metadatos
    if (SIN_LONGITUD.has(marcador)) {
      i += 2;
      continue;
    }
    if (marcador === 0xe1 && EXIF.every((b, k) => bytes[i + 4 + k] === b)) return true;
    i += 2 + lee16(i + 2);
  }
  return false;
}
```

En `saskesita/tests/subida-celular.encendido-movil.spec.ts`: borrar la línea `import type { Page } from "@playwright/test";`; cambiar `import { dimensionesJpeg } from "./helpers/imagenes";` por `import { dimensionesJpeg, imagenDeRuido } from "./helpers/imagenes";`; y borrar el comentario y la función `imagenDeRuido` (de la línea `/**` que sigue a `const MB = 1024 * 1024;` hasta el `}` que cierra la función, con la línea en blanco de después). Las llamadas de `:147` y `:180` no cambian.

- [ ] **Step 4: Correrlas y verlas pasar**

Run: `npx vitest run --project unit tests/unit/imagenes-exif.test.ts`
Expected: PASS, 5 pruebas.

Run: `npx tsc --noEmit && npx eslint tests/helpers/imagenes.ts tests/unit/imagenes-exif.test.ts tests/chat-movil.encendido-movil.spec.ts tests/subida-celular.encendido-movil.spec.ts`
Expected: sin errores.

Run: `npx supabase status && PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido-movil --workers 1 tests/chat-movil.encendido-movil.spec.ts tests/subida-celular.encendido-movil.spec.ts`
Expected: PASS, 2 pruebas (la del comprobante sigue igual con `imagenDeRuido` movida). Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`).

- [ ] **Step 5: Commit**

```bash
git add saskesita/tests/helpers/imagenes.ts saskesita/tests/unit/imagenes-exif.test.ts saskesita/tests/chat-movil.encendido-movil.spec.ts saskesita/tests/subida-celular.encendido-movil.spec.ts
git commit -m "$(cat <<'MSG'
test(chat): el chat desde un iPhone, con la foto grande sin GPS y el HEIC

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

---

### Task 10: Cierre de la Parte 3 (G15)

**Files:**
- Ninguno nuevo. Solo cambia algo si la regresión encuentra un fallo; el arreglo va en el archivo de la tarea que lo causó, con su prueba.

**Interfaces:**
- Consumes: todo lo de T1 a T9.
- Produces: la Parte 3 en verde sobre una base recién hecha, lista para P4 (panel), P5 (correos) y P6 (constancias).

- [ ] **Step 1: La base desde cero y la sesión de las pruebas**

Run: `npx supabase status`
Expected: API en 54331 y base en 54332 (G8). Si no, se detiene aquí.

Run: `npx supabase db reset && node scripts/sembrar-qa.mjs && npx playwright test -c playwright.fase7a.config.ts --project setup`
Expected: la 0053 de P1 se aplica sin error; la siembra termina; `setup` en verde.

- [ ] **Step 2: Tipos, estilo y la regresión de Vitest**

Run: `npx tsc --noEmit && npm run lint`
Expected: sin errores.

Run: `npm run test:ci`
Expected: PASS. Entre ellas, las de esta parte: `chat-reglas`, `reducir-foto`, `chat-vista`, `chat-burbuja`, `componentes-legales`, `mi-pedido-chat`, `mi-pedido-vista`, `cuenta-mensajes`, `whatsapp-mi-pedido`, `lo-que-sigue-pago`, `lo-que-sigue-acciones`, `plantillas-pago`, `plantillas-avisos`, `rpc-revocadas`, `imagenes-exif` y `errores-codigos` (unit); `acciones-chat` y `chat-foto-ruta` (contract).

Run: `npm run test:db`
Expected: PASS, con `tests/integracion/chat-fotos.test.ts` y `tests/integracion/preventa-revertir-pena.test.ts`.

- [ ] **Step 3: Las E2E de la parte**

Run: `NEXT_PUBLIC_SITE_URL=http://localhost:3100 npm run build`
Expected: el build termina sin errores (G11: después se corre con `PW_YA_CONSTRUIDO=1`).

Run: `PW_YA_CONSTRUIDO=1 PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/chat-invitada.encendido.spec.ts tests/chat-clienta.encendido.spec.ts tests/procesos-automaticos.encendido.spec.ts tests/postventa-correos.encendido.spec.ts`
Expected: PASS. Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`).

Run: `PW_YA_CONSTRUIDO=1 PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido-movil --workers 1 tests/chat-movil.encendido-movil.spec.ts tests/subida-celular.encendido-movil.spec.ts`
Expected: PASS. Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`).

Run: `PW_YA_CONSTRUIDO=1 npx playwright test -c playwright.fase7a.config.ts --project dinero --workers 1 tests/compra-topes.dinero.spec.ts`
Expected: PASS (tienda apagada: «Mi pedido» con WhatsApp).

Run: `PW_YA_CONSTRUIDO=1 PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= TIENDA_ENCENDIDA=1 npx playwright test -c playwright.fase7a.config.ts --project dinero --workers 1 tests/compra-topes.dinero.spec.ts`
Expected: PASS (tienda encendida: «Mi pedido» con «Escribir un mensaje»).

Run: `npx supabase status && psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select public.version_esquema()"`
Expected: `36` (G6). Las specs encendidas apagan la tienda en su `afterAll` (`apagarTienda()`) y la de `TIENDA_ENCENDIDA=1` en su `globalTeardown`.

- [ ] **Step 4: Nada a medias**

Run: `git status --short`
Expected: limpio. Si la regresión obligó a un arreglo, sus archivos salen aquí.

Run: `git grep -nE "TBD|TODO|FIXME" -- src/lib/chat src/components/chat src/lib/datos/acciones-chat.ts "src/app/(tienda)/cuenta/mensajes" "src/app/(tienda)/pedido/[numero]/mensajes"`
Expected: nada.

- [ ] **Step 5: Commit (solo si algo cambió)**

Si el paso 4 mostró archivos, se agregan uno por uno y:

```bash
git add <cada archivo que salió en git status, con su ruta>
git commit -m "$(cat <<'MSG'
test(chat): cierre de la parte 3 en verde

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

Si no cambió nada, no hay commit (G15).

---

## Textos nuevos para el abogado

Todo lo que esta parte pone a la vista de la clienta y toca un derecho o un dato personal (G29). P2·T7 y P6·T5 los juntan en el runbook. Las referencias son del documento legal `docs/legal/2026-12-16-textos-legales-para-abogado.md` (diseño 18).

| # | Dónde | Texto | Por qué va | Tarea |
|---|---|---|---|---|
| 1 | `AvisoSimplificado`, contexto `mensajes` (junto a la caja) | «Tus mensajes y fotos solo los ve la tienda; los usamos para atenderte y cada uno se borra 12 meses después de enviarse, como explica nuestro Aviso de privacidad.» | Aviso simplificado (diseño 18) | T5 |
| 2 | `CajaMensaje`, lado de la clienta | «¿Es tu comprobante de pago? Súbelo en «Subir comprobante» de tu pedido. Solo si el sitio ya no te deja, mándanos aquí una captura y lo revisamos.» | Toca la T&C 4.5 (cómo se manda un comprobante) | T5 |
| 3 | `CajaMensaje`, lado de la clienta | «No mandes aquí tu CLABE: tu cuenta para un reembolso va en «Mi pedido», con un código a tu correo.» | T&C 10.1 y política 6.1 (17.3) | T5 |
| 4 | «Mi pedido» (`LoQueSigue.tsx:415`) y correo `tercerRechazo` (`pago.ts:104`) | «Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje antes del {fecha}; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.» Sin fecha, el correo dice «… Escríbenos un mensaje antes de la fecha que ves en «Mi pedido»; …»: esa forma la corrige P5·T3 (hoy dice «antes del la fecha…»). | §4.6 «Tercer rechazo» (`:589`) y T&C 4.5 (`:116`); 13.3, fila 1 | T8 |
| 5 | «Mi pedido» (`LoQueSigue.tsx:413`) | «Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje.» | T&C 4.5; 13.2 | T8 |
| 6 | «Mi pedido» (`LoQueSigue.tsx:406`) y correo `comprobante_rechazado` (`pago.ts:233`) | «Si ya nos habías transferido, escríbenos un mensaje antes del {fecha} con una captura de tu comprobante: {lo que sigue}» | T&C 4.5; 13.3, fila 4 | T8 |
| 7 | «Mi pedido» (`LoQueSigue.tsx:201`) y correo `cancelado_plazo` de contra entrega (`pago.ts:330`) | «Si se te pasó, escríbenos un mensaje antes del {fecha}: si las piezas siguen disponibles, coordinamos la entrega.» | T&C 5.5 (`:143`); 13.3, fila 6 | T8 |
| 8 | «Mi pedido» (`CancelarCompra`, `por_validar`) | «Si ya te enviamos lo de existencia, en línea solo puedes cancelar la preventa; mientras revisamos un comprobante, escríbenos un mensaje.» | T&C 8.2 (17.7) | T8 |
| 9 | `REGRESO_SIN_COSTO` («Mi pedido» y correo `devolucion_rechazada`) | «Te escribimos para regresarte tus piezas sin costo para ti.» | 13.3, fila 8 | T8 |
| 10 | «Mi pedido» (`LoQueSigue.tsx:47`) | «No pudimos aceptar tu pago. Escríbenos un mensaje y lo resolvemos contigo.» | 13.2 (mismo sentido que hoy, otro canal) | T8 |
| 11 | «Mi pedido» (`LoQueSigue.tsx:474`) | «Pídenos los datos bancarios con un mensaje para completar tu pago.» | 13.2 (T&C 4.1: a qué cuenta se paga) | T8 |
| 12 | `codigos.ts` (5.7) | `LIMITE_COMPROBANTES`: «Ya no puedes subir más comprobantes desde el sitio. Escríbenos y lo resolvemos contigo.»; `CUOTA_DIARIA`: «Por ahora no podemos recibir archivos. Escríbenos y lo resolvemos contigo.»; `SOLO_PREVENTA_CANCELABLE`: «En línea puedes cancelar todo el pedido o solo la preventa. Para otras piezas, escríbenos.»; `FUERA_DE_PLAZO`: «El plazo para hacer esto ya terminó. Escríbenos y lo revisamos.» | T&C 4.5, 8.2 y 8.3 (sin canal) | T8 |
| 13 | «Mi cuenta → Mensajes» con la tienda apagada | «Muy pronto podrás escribirnos aquí. Mientras, escríbenos por WhatsApp.» | No cambia un derecho; se lista porque es texto nuevo a la vista | T7 |

Los renglones 4, 6 y 7 son las frases de sus correos, letra por letra: si el abogado cambia una, cambia en los dos lugares (y en `lo-que-sigue-pago.test.ts`, que compara el correo con «Mi pedido»).

## Autorrevisión

**Lo que pide el diseño → dónde.**

| Lo que pide el diseño | Dónde |
|---|---|
| 4.1 «Mi cuenta → Mensajes», `NavLateral` con `conMensajes` | T7 |
| 4.1 «Escríbenos sobre este pedido» en el pedido de la cuenta, y el chip «Sobre el pedido» | T6 (el enlace), T5 (el chip), T7 (la página con `?pedido=`) |
| 4.2 Sección `#mensajes` de «Mi pedido», aviso «… · Leer», pedido de cuenta abierto con su enlace, enlace vencido | T6 |
| 4.3 Burbujas, fotos, caja, líneas del comprobante y la CLABE, aviso simplificado, borradores, actualización cada 10 s, leído, historial y errores | T5 (y T1 para `puedeEnviar` y los borradores) |
| 4.4 Con la tienda apagada | T7 (la página y el menú), T8 (`ctx.chat` nulo: «Mi pedido» como hoy) |
| 7.4 `puedeEnviar`, `BORRADORES`, `hrefConBorrador` | T1 |
| 7.4 `acciones-chat.ts` y `leerChatClienta`; `limitePorIp("chat", 40, 600)` y `("chat_foto", 30, 600)` (sección 10) | T3 |
| 7.4 La prueba nueva de `rpc-revocadas.test.ts` | T4 |
| 7.5 Las dos rutas de foto de la clienta | T4 |
| 7.5 `Conversacion`, `Burbuja`, `CajaMensaje`, `VisorFoto`, `canal.ts` y `vista.ts` (lo de la clienta) | T5 |
| 7.5 `SeccionMensajesPedido`, `ContextoMiPedido.chat`, `VistaMiPedido` | T6 |
| 7.5 `reducir-foto.ts` | T2 |
| 8 `accept` sin `capture`, `reducir(…, { siempre: true })`, `esMimeFotoChat`, `revisarFotoSubida` | T2 (y T5 para el selector) |
| 8 Subirla: `prepararFotoAction` y `confirmarFotoAction` | T3 |
| 8 Verla: rutas de la clienta | T4 |
| 13.1 filas 12, 14 a 19 y 21 (lo de «Mi pedido») | T6 (14 y 21), T8 (12, 15 a 19) |
| 13.2 filas 1 a 13 | T8 (la 14, `form-datos.tsx`, es de P7·T9) |
| 13.3 filas 1, 4, 6 y 8 | T8 |
| 15.1 Unitarias de la clienta (`chat-reglas`, `chat-burbuja`, `reducir-foto`, `lo-que-sigue-pago`, `lo-que-sigue-acciones`, `whatsapp-mi-pedido`, `plantillas-pago` y `plantillas-avisos` en sus filas) | T1, T2, T5, T8 |
| 15.2-1 `chat-clienta.encendido.spec.ts` (lo de la clienta) | T7 |
| 15.2-2 `chat-invitada.encendido.spec.ts` | T6 |
| 15.2-4 `chat-movil.encendido-movil.spec.ts` | T9 |
| 17.7 `CancelarCompra` con `chat` | T8 |
| 18 Textos para el abogado de esta parte | «Textos nuevos para el abogado», arriba |
| G15 Cierre | T10 |

**Revisado:**
- Sin «TBD», «TODO», «similar a…» ni «etc.» en los pasos; cada Modify lleva su ancla de texto (G26).
- Los nombres son los mismos en todas las tareas: `ctx.chat`, `hrefConBorrador`, `EnlaceEscribir`, `seccionMensajes`, `imagenDeRuido`, `conExifGps` y `tieneExif`.
- Los textos de «Mi pedido» con el chat son, letra por letra, los de sus correos (filas 1, 4 y 6), y los dos lados los fija `lo-que-sigue-pago.test.ts`.
- Lo de P1 (`tipos.ts`, la parte de P1 de `reglas.ts`, `tests/helpers/chat.ts`, la 0053) y lo de P5 (filas 2, 3, 5 y 7, `botonChat`) no se tocan (P3-2 y P3-6).

## Notas para quien ejecuta

1. **`ResultadoChat` por omisión.** En `tipos.ts` (P1), `ResultadoChat<T extends object = object>` (contrato 5.8): con el `T` por omisión `object`, `{ ok: true }` se asigna a `ResultadoChat` sin conversión. Por eso `marcarLeidaAction` conserva la firma del contrato (`Promise<ResultadoChat>`) y su `return` es `return { ok: true };` (T3), sin `as`. No se cambia `tipos.ts` (P3-2) ni la firma.
2. **`server-only` no está instalado.** Los proyectos `unit` y `contract` no lo resuelven: toda prueba que pinta `VistaMiPedido` simula `@/lib/datos/acciones-chat` (T6 lo agrega a `mi-pedido-vista.test.ts`; `mi-pedido-chat` y `whatsapp-mi-pedido` ya lo traen), y las pruebas de acciones y rutas simulan `server-only`. Por lo mismo, `VistaMiPedido` arma `` `/pedido/${encodeURIComponent(mi.numero)}#mensajes` `` sin importar `rutaPedido` de `cookie.ts`.
3. **Sin correo en las E2E de esta parte (P3-5).** Donde el diseño (15.2-2) recupera el enlace con el código del correo, `chat-invitada` usa `tokenDe(pedidoId)` (`tests/helpers/pedido-confiable.ts:397`), que emite un acceso nuevo como lo hace «Envíame un enlace nuevo». Lo del correo «Saskesita te contestó» es de P5·T7.
4. **`compra-topes.dinero.spec.ts` corre de dos formas.** El proyecto `dinero` corre con la tienda apagada; con `TIENDA_ENCENDIDA=1` (`tests/helpers/entorno.ts:88`) corre encendida. Los textos de «Mi pedido» de `:117`, `:124-129` y `:144` dependen de eso; los de los códigos (`:94` y `:197`) no. Se corren las dos (T8 y T10).
5. **`LoQueSigue.tsx:413` no se alcanza hoy.** Ese texto sale con `vencido` y sin `escribirVencido` ni `finGraciaSaldo`: con `concepto` `completo` o `anticipo` gana `escribirVencido`, con `saldo` gana `finGraciaSaldo`, y un `envio_extra` vencido sin revisión regresa `null` antes. Por eso `whatsapp-mi-pedido` no tiene un caso para él; igual cambia con `porDonde`, para que no quede un «WhatsApp» si un cambio futuro lo vuelve alcanzable.
6. **Plantillas en una sola cadena.** En «Mi pedido», un texto que cambia según `ctx.chat` va en una sola plantilla (`` {`…${ctx.chat ? "…" : "…"}…`} ``): con pedazos sueltos de JSX, `renderToStaticMarkup` mete `<!-- -->` y las pruebas que buscan la frase entera fallan.
7. **`preventa-revertir-pena.test.ts` no cambia.** Su `ctx` no trae `chat`, así que sigue viendo WhatsApp; su `:445` es la fila 2 de 13.3 (P5·T3).
8. **Orden.** T1 a T5 no tocan «Mi pedido»; T6 agrega `ctx.chat` sin cambiar textos; T8 cambia los textos. Entre T6 y T8, con la tienda encendida, «Mi pedido» tiene la sección del chat y todavía dice WhatsApp: es lo esperado, y por eso T8 corre `procesos-automaticos` y `postventa-correos`.
9. **Archivos de prueba nuevos (contrato §2 y §6, desde el 2026-12-29).** `tests/unit/mi-pedido-chat.test.ts` (T6), `tests/unit/cuenta-mensajes.test.ts` (T7) y `tests/unit/imagenes-exif.test.ts` (T9) son las pruebas que fallan primero de esas tareas; `tests/unit/mi-pedido-vista.test.ts` (T6) solo suma el doble de `@/lib/datos/acciones-chat` (punto 2), por «Si algo se rompe», 1. Ninguna toca un archivo de otra parte.
