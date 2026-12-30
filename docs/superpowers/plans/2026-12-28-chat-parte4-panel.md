# Parte 4 · El panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la administradora y la auxiliar lean y contesten los mensajes de las clientas desde el panel:
- «Mensajes» en el menú, con su contador «sin leer»;
- la bandeja `/panel/mensajes`, con «Sin contestar», «Todas», «Resueltas» y la búsqueda;
- la conversación `/panel/mensajes/[id]`, con la caja para contestar (texto y fotos), los datos de la clienta y «Marcar como resuelta»;
- «Mensajes de este pedido» y «Escribirle a la clienta» en el detalle del pedido, y «Escribirle a la clienta» en la ficha;
- el caso de la tarjeta «Mensajes sin contestar» de «Hoy», que enlaza a la conversación también para la auxiliar;
- el texto nuevo de la tarjeta «Correos de la tienda»;
- las E2E del panel y la parte de la dueña de la E2E de la clienta.

El almacén no ve nada de esto.

**Architecture:**
- Las lecturas del primer render van en `src/lib/chat/leer.ts` (`server-only`, con la sesión): `leerBandeja`, `leerConversacionPanel` y `mensajesDePedidoPanel`.
- Las acciones van en `src/lib/datos/acciones-chat-panel.ts` (`"use server"`, con la sesión, `resolverRpc`, `fallo` y `esPersonal`). Las siete empiezan con `exigirMismoOrigen()` y revisan sus argumentos antes de llamar a la base. Ninguna redirige (D17) ni toca la caché (G16).
- El service role solo aparece en `prepararFotoPanelAction` (firmar la subida) y `confirmarFotoPanelAction` (bajar los bytes con `revisarFotoSubida`), y siempre después de `esPersonal` (G24). `autorizar_foto_panel` y `registrar_foto_panel` se llaman con la sesión.
- `canal.ts` suma `canalPanel` y `vista.ts` suma `vistaDePanel`. Así `Conversacion` (P3·T5) sirve al panel sin cambiar una línea (D18, D19): la página le pasa `clave: { lado: "panel", conversacionId }` e `inicial: vistaDePanel(c)`.
- La ruta `/panel/mensajes/foto/[id]` firma con la sesión, como `src/app/panel/comprobantes/[id]/archivo/route.ts`.
- Lo que no es componente vive en `src/lib/chat/bandeja.ts`, módulo puro: los filtros, el nombre del renglón, el último mensaje, «espera hace 3 h» y «Resuelta el 24/12 a las 10:15 por Luz».
- «Escribirle a la clienta» corre `abrirConversacionAction` y navega con `window.location.assign`. «Marcar como resuelta» usa `useAccionPanel().ejecutar`, que termina con una recarga dura (G23).

**Tech Stack:**
- TypeScript estricto: el `tsc` del repo revisa también `tests/`.
- Next.js 16 App Router: páginas de servidor con `searchParams` como `Promise`, Server Actions y un Route Handler. Antes de escribir la página o la ruta se leen `saskesita/AGENTS.md` y las guías de `saskesita/node_modules/next/dist/docs/`.
- Supabase: RPC con la sesión, RLS y URLs firmadas de Storage.
- Vitest, proyectos `unit` y `contract`. Las pruebas de componentes usan el arnés de hooks de `tests/unit/_arnes-react.ts`, porque no hay jsdom.
- Playwright con `playwright.fase7a.config.ts` (puerto 3100), proyectos `encendido` y `admin`, y `@axe-core/playwright`.
- La pila local de Supabase de este worktree: API 54331, base 54332 y Mailpit 54334.

**Spec:** `/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/docs/superpowers/specs/2026-12-24-chat-tienda-design.md`. Secciones que cubre esta parte:
- 5.1 a 5.5 (el panel);
- 7.4 y 7.5, en lo del panel: `acciones-chat-panel.ts`, las tres lecturas del panel de `leer.ts`, las páginas `/panel/mensajes` y `/panel/mensajes/[id]` y la ruta de foto del personal;
- 8, en lo del panel: el personal sube con `prepararFotoPanelAction` y `confirmarFotoPanelAction`, y su ruta de foto firma con la sesión;
- 9: el texto de la tarjeta «Correos de la tienda»;
- 11: `textoCaso` con `switch` y `cuantoLleva`;
- 15.2-3, y la parte de la dueña de 15.2-1 (ve el contador y el mensaje marcado con su foto, y contesta).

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

- **P4-1 · Depende de P3 completa y del permiso de P2·T4.** Antes de la Tarea 1 se comprueba que estén:
  - `grep -n '"mensajes"' saskesita/src/lib/auth/permisos.ts` da dos líneas (la unión y `PERMISOS_POR_SECCION`);
  - existen `saskesita/src/lib/chat/{tipos,reglas,leer,canal,vista,fotos-servidor}.ts`, `saskesita/src/components/chat/Conversacion.tsx`, `saskesita/tests/helpers/{chat,chat-e2e}.ts`, `saskesita/tests/unit/chat-vista.test.ts`, `saskesita/tests/contract/chat-foto-ruta.test.ts` y `saskesita/tests/chat-clienta.encendido.spec.ts`;
  - `grep -n "export function esMimeFotoChat" saskesita/src/lib/archivos/firma-archivo.ts` y `grep -n "export async function imagenDeRuido" saskesita/tests/helpers/imagenes.ts` dan una línea cada uno.

  Si falta algo, no se empieza (contrato, sección 3, «Si algo se rompe», 3).
- **P4-2 · Los archivos que crea P3 se tocan solo al final y sin conocer sus mocks.**
  - En `chat-vista.test.ts` y `chat-foto-ruta.test.ts`, el `describe` de esta parte arma sus dobles en un `beforeAll` propio, con `vi.doMock` e `import()` dinámico, y los quita en su `afterAll`.
  - Así no depende de los `vi.mock` que haya puesto P3 ni los cambia, y corre después de los `describe` de P3 (Vitest corre los de un archivo en orden).
  - Única excepción: el doble de `@/lib/datos/acciones-chat-panel` que T4 suma con `vi.mock` arriba de cinco pruebas de P3 (`chat-vista`, `mi-pedido-vista`, `mi-pedido-chat`, `cuenta-mensajes` y `whatsapp-mi-pedido`). Se suma junto al de `acciones-chat` y no cambia ningún mock de P3.
  - Los `import` que esta parte suma a un archivo de P3 se juntan con los que ya estén: si el módulo ya está importado, se agregan los nombres que falten a esa línea; si no, va una línea nueva al final de los `import`.
- **P4-3 · Lo del panel no se ve en la tienda web.**
  - Ningún texto de esta parte lo ve la clienta, salvo la firma «Saskesita» que ya fija P3 (`vistaDeClienta`).
  - El nombre de quien contestó («contestó Luz») solo sale en el panel (`vistaDePanel`).
- **P4-4 · La lectura del panel no marca leído.**
  - `leerConversacionPanel` (servidor) no llama a `marcar_leida_panel`. Lo marca `Conversacion` cuando la conversación ya está a la vista, con `canalPanel().marcarLeida` (diseño 5.4).
  - Ninguna página de esta parte llama a una acción durante el render.
- **P4-5 · Los selectores de las E2E salen del diseño.**
  - La caja es «Tu mensaje», «Agregar fotos» y «Enviar»; la lista es `role="log"` (diseño 4.3); el chip es «Sobre el pedido …» (5.9).
  - Para lo que el diseño no nombra (la lista «Sobre el pedido» de la caja), se usa el `combobox` de nombre «Sobre el pedido» (su `<label>`), el único `select` dentro de `#contenido`.

## Mapa de archivos

Rutas desde la raíz del worktree. Nada de esta parte queda fuera de git.

| Archivo | Tarea | Qué |
|---|---|---|
| `saskesita/src/lib/panel/menu.ts` | 1 | Modificar: `contador` acepta `"sinLeer"`, la entrada «Mensajes» antes de «Envíos», `LEYENDA.sinLeer` y `contadores.sinLeer` (5.10). |
| `saskesita/src/app/panel/layout.tsx` | 1 | Modificar: `contarSinLeer()` y el tercer valor del `Promise.all` (5.10). |
| `saskesita/tests/unit/menu-panel.test.ts` | 1 | Modificar: `C` suma `sinLeer`; las listas de «Ventas» de la administradora y del «Más» de la auxiliar; una prueba nueva del contador. |
| `saskesita/tests/unit/panel-layout-alertas.test.ts` | 1 | Modificar: el doble de `createClient` aprende `.not(…)` (si no, la rama de la auxiliar truena); un `describe` nuevo al final con el contador por rol. |
| `saskesita/tests/unit/caja-busqueda-panel.test.ts` | 1 | Modificar: el mismo doble de `createClient` aprende `.not(…)`. |
| `saskesita/tests/acceso-personal.dinero.spec.ts` | 1 | Modificar: el menú de la auxiliar suma «Mensajes». |
| `saskesita/src/lib/datos/acciones-chat-panel.ts` | 2 | Crear: las siete acciones del panel (5.8). |
| `saskesita/src/lib/chat/leer.ts` | 2 | Modificar: `leerBandeja`, `leerConversacionPanel` y `mensajesDePedidoPanel` al final (5.8). |
| `saskesita/tests/contract/acciones-chat-panel.test.ts` | 2 | Crear: las acciones y las tres lecturas del panel. |
| `saskesita/src/app/panel/mensajes/foto/[id]/route.ts` | 3 | Crear: la foto para el personal (5.9). |
| `saskesita/tests/contract/chat-foto-ruta.test.ts` | 3 | Modificar: un `describe` al final, para la ruta del panel. |
| `saskesita/src/lib/chat/canal.ts` | 4 | Modificar: `ClaveCanal` del panel, el cuerpo de `canalDe` y `canalPanel` al final (5.9). |
| `saskesita/src/lib/chat/vista.ts` | 4 | Modificar: `vistaDePanel` al final (5.9). |
| `saskesita/tests/unit/chat-vista.test.ts` | 4 | Modificar: un `describe` al final. |
| `saskesita/tests/unit/mi-pedido-vista.test.ts`, `mi-pedido-chat.test.ts`, `cuenta-mensajes.test.ts` y `whatsapp-mi-pedido.test.ts` | 4 | Modificar: el doble de `@/lib/datos/acciones-chat-panel` (también en `chat-vista.test.ts`): `canal.ts` lo importa y trae `server-only`. |
| `saskesita/src/lib/chat/bandeja.ts` | 5, 6 | Crear (T5): `POR_PAGINA_BANDEJA`, `FILTROS_BANDEJA`, `filtroDe`, `hrefBandeja`, `textoFotos`, `nombreFila`, `textoUltimo`, `cuandoFila` y `textoVacio`. T6 suma `textoResuelta` al final. |
| `saskesita/src/app/panel/mensajes/page.tsx` | 5 | Crear: la bandeja (diseño 5.3). |
| `saskesita/tests/unit/chat-bandeja.test.ts` | 5, 6 | Crear (T5): `bandeja.ts` y la página de la bandeja. T6 suma un `describe` al final (D22). |
| `saskesita/src/app/panel/mensajes/[id]/page.tsx` | 6 | Crear: la conversación (diseño 5.4). |
| `saskesita/src/app/panel/mensajes/[id]/_componentes/resolver.tsx` | 6 | Crear: «Marcar como resuelta». |
| `saskesita/src/app/panel/_componentes/escribirle-clienta.tsx` | 7 | Crear: «Escribirle a la clienta» y `destinoConversacion`. |
| `saskesita/src/app/panel/pedidos/[id]/_componentes/mensajes-pedido.tsx` | 7 | Crear: el recuadro «Mensajes de este pedido». |
| `saskesita/src/app/panel/pedidos/[id]/page.tsx` | 7 | Modificar: `mensajesPedido` y `config` en el `Promise.all` y el recuadro antes de «Acciones» (sección 6 del contrato, D41). |
| `saskesita/src/app/panel/clientes/[id]/page.tsx` | 7 | Modificar: «Escribirle a la clienta» en «Datos», con la tienda encendida. |
| `saskesita/tests/unit/panel-vistas.test.ts` | 7 | Modificar: el mock de `@/lib/datos/acciones-chat-panel` (lo cambia después P6·T7) y un `describe` al final. |
| `saskesita/tests/unit/panel-ficha-clienta.test.ts` | 7 | Modificar: los dobles de `config-publica` y de `escribirle-clienta`, y una prueba del botón. |
| `saskesita/src/lib/hoy/tareas.ts` | 8 | Modificar: `cuantoLleva` y `textoCaso` con `switch` (5.10). |
| `saskesita/tests/unit/hoy-tareas.test.ts` | 8 | Modificar: `cuantoLleva` en el `import` y un `describe` al final. |
| `saskesita/tests/hoy-colas.admin.spec.ts` | 8 | Modificar: tres `import` y un `test(…)` al final del `test.describe` (la tarjeta «Mensajes sin contestar»). |
| `saskesita/src/app/panel/configuracion/_componentes/formularios-fase3.tsx` | 9 | Modificar: la descripción de «Correos de la tienda» (diseño 9). |
| `saskesita/tests/unit/correos-tienda.test.ts` | 9 | Crear (D22). |
| `saskesita/tests/helpers/chat-e2e.ts` | 10 | Modificar: los ayudantes del panel al final (5.12). |
| `saskesita/tests/chat-panel.encendido.spec.ts` | 10 | Crear: el recorrido 15.2-3, con un solo `test.describe` principal (5.12). |
| `saskesita/tests/chat-clienta.encendido.spec.ts` | 10 | Modificar: un `import` ampliado, dos nuevos al final de los `import` y la parte de la dueña de 15.2-1, antes del `});` que cierra el `test.describe` principal. |

## Interfaces que comparte todo el plan

Copia literal de la sección 5 del contrato: lo que esta parte usa o produce. Si algo de aquí no coincide con el contrato, manda el contrato.

### De 5.2 · Las funciones del personal (las escribe P1·T4)

Todas llevan `set search_path = ''`. «definer» quiere decir `security definer`. Permisos (G5): primero `revoke all on function <firma> from public, anon, authenticated, service_role;` y después el `grant execute` de la columna. «Nadie» quiere decir sin `grant`.

| # | Firma (como la lee `to_regprocedure`) | Regresa | Atributos | `grant execute` a | Tarea |
|---|---|---|---|---|---|
| 14 | `public.bandeja_mensajes_panel(text,text,integer)` | `jsonb` | definer, stable, plpgsql | `authenticated` | P1·T4 |
| 15 | `public.conversacion_panel(uuid,bigint,bigint)` | `jsonb` | definer, stable, plpgsql | `authenticated` | P1·T4 |
| 16 | `public.enviar_mensaje_panel(uuid,uuid,text,uuid[],bigint)` | `bigint` | definer, volatile, plpgsql | `authenticated` | P1·T4 |
| 17 | `public.abrir_conversacion_panel(uuid,uuid)` | `uuid` | definer, volatile, plpgsql | `authenticated` | P1·T4 |
| 18 | `public.marcar_leida_panel(uuid,bigint)` | `void` | definer, volatile, plpgsql | `authenticated` | P1·T4 |
| 19 | `public.resolver_conversacion_panel(uuid)` | `void` | definer, volatile, plpgsql | `authenticated` | P1·T4 |
| 20 | `public.autorizar_foto_panel(uuid,text,integer)` | `text` | definer, volatile, plpgsql | `authenticated` | P1·T4 |
| 21 | `public.registrar_foto_panel(uuid,text,text)` | `uuid` | definer, volatile, plpgsql | `authenticated` | P1·T4 |
| 22 | `public.mensajes_de_pedido_panel(uuid,integer)` | `jsonb` | definer, stable, plpgsql | `authenticated` | P1·T4 |

**Nombres de los argumentos y valores por omisión**, los del diseño 7.1 y 7.2:
- 14 `p_filtro text default 'todas', p_q text default null, p_pagina integer default 1` (por eso la firma de la fila 14 es `(text,text,integer)`, corregida el 2026-12-29); 15 `p_id, p_desde_id bigint default null, p_antes_id bigint default null`; 16 `p_conversacion_id, p_pedido_id, p_texto, p_fotos, p_visto_hasta`; 17 `p_cliente_id, p_pedido_id`; 18 `p_conversacion_id, p_hasta_id`; 19 `p_conversacion_id`; 20 `p_conversacion_id, p_mime, p_tamano`; 21 `p_conversacion_id, p_ruta, p_sha256`; 22 `p_pedido_id, p_limite integer default 5`; 23 `p_tope integer default 1000`.

### De 5.3 · Qué hacen y qué regresan

Convenciones de esta sección:
- Las llaves de `jsonb` van tal cual, en `snake_case`. Los `uuid` van como texto, los `bigint` y `integer` como número y los `timestamptz` como los arma `to_jsonb` o `jsonb_build_object`.
- «Ronda» y «leído» son las del diseño 6.2. La marca de lo leído siempre se calcula así: `<lado>_leyo_hasta = greatest(<lado>_leyo_hasta, least(coalesce(X, 0), coalesce(<id máximo de la conversación>, 0)))`, y después `<lado>_sin_leer_desde = public._chat_sin_leer_desde(id, <autor del otro lado>, <lado>_leyo_hasta nuevo)`.
- Toda función que cambia una conversación la bloquea primero con `select … for update`, en una sentencia aparte (diseño 6.2, «Candados»).

**Reglas comunes de las nueve del personal (14 a 22):**
1. `if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;`
2. La persona que escribe: `(select ua.id from public.usuarios_admin ua where ua.auth_user_id = (select auth.uid()) and ua.activo limit 1)`.
3. Con la tienda apagada (la misma lectura de la clienta), `raise exception 'CHAT_NO_DISPONIBLE'` en 16, 17, 20 y 21. Las demás funcionan siempre.
4. Los errores van con `raise exception 'CODIGO'`.

**14 · `bandeja_mensajes_panel`** → `{"total": integer, "filas": [{"id", "nombre": text|null, "invitada": boolean, "pedido_numero": text|null, "extracto": text, "fotos": integer, "ultimo_autor", "ultimo_mensaje_en", "esperando_desde": timestamptz|null, "sin_leer": boolean, "estado"}]}`.
- Solo conversaciones con `ultimo_mensaje_en is not null`. `p_filtro`: `'sin_contestar'` (`esperando_desde is not null`), `'resueltas'` (`estado = 'resuelta'`) o `'todas'`; cualquier otro valor, o nulo, vale `'todas'`.
- `total` cuenta las filas con el filtro y la búsqueda, sin la página.
- Orden:
  - `'sin_contestar'`: `esperando_desde, id`;
  - `'todas'`: `(esperando_desde is null), esperando_desde, ultimo_mensaje_en desc, id`;
  - `'resueltas'`: `ultimo_mensaje_en desc, id`.
- Página: 25 filas, `offset (greatest(coalesce(p_pagina, 1), 1) - 1) * 25`.
- `nombre`: de cuenta, `nullif(btrim(clientes.nombre), '')`; de invitada, `nullif(btrim(pedidos.direccion_envio->>'nombre_destinatario'), '')`. `invitada`: `pedido_id is not null`.
- `pedido_numero`: de invitada, su pedido; de cuenta, el del último mensaje marcado (el de `id` mayor con `pedido_id` no nulo), o nulo.
- `extracto`: `left(<texto del último mensaje>, 80)`, `''` si es solo de fotos. `fotos`: cuántas tiene el último mensaje. `sin_leer`: `tienda_sin_leer_desde is not null`.
- `p_q` (con `btrim` y vacío = sin búsqueda): normaliza en línea como `buscar_pedidos_panel` (`lower`, `extensions.unaccent('extensions.unaccent', …)` y lo que no es letra ni dígito a espacio), contra el nombre y el correo (`clientes.email` o `pedidos.email`). Si `p_q` cumple `^(SK-?|#)?[0-9]+$` (en mayúsculas y sin espacios), busca además por número, con la regla de `_acceso_pedido`: la conversación de esa invitada o la de la cuenta dueña de ese pedido. La comparación se copia de `buscar_pedidos_panel` (0051 §1), sin llamarla.

**15 · `conversacion_panel`** → `{"conversacion": {"id", "estado", "resuelta_en", "resuelta_por_nombre": text|null, "creada_en", "ultimo_mensaje_en", "ultimo_autor", "esperando_desde", "sin_leer": boolean, "tienda_leyo_hasta": bigint, "fotos_usadas": integer}, "clienta": {"nombre": text|null, "email": text|null, "telefono": text|null, "cliente_id": uuid|null, "invitada": boolean}, "pedidos": [{"id", "numero", "estado", "creado_en"}], "mensajes": [{"id", "autor", "personal_nombre": text|null, "texto", "creado_en", "pedido_id": uuid|null, "pedido_numero": text|null, "fotos": [uuid]}], "hay_anteriores": boolean}`.
- Si no existe, `raise exception 'CHAT_NO_EXISTE'`. No marca leído.
- `clienta`: de cuenta, `clientes.nombre`, `email` y `telefono`; de invitada, el nombre de quien recibe, `pedidos.email` y `pedidos.telefono`.
- `pedidos`: de cuenta, los 10 más recientes de su `cliente_id` sin `eliminado_en`, del más nuevo al más viejo; de invitada, el suyo.
- `personal_nombre` y `resuelta_por_nombre`: `usuarios_admin.nombre`.
- Páginas: la misma regla de `mensajes_clienta`, con `p_desde_id` y `p_antes_id`.

**16 · `enviar_mensaje_panel`** → el `id` del mensaje.
- Revisa la tienda apagada, después la conversación (`CHAT_NO_EXISTE`) y después el pedido: con `p_pedido_id`, de cuenta debe tener `cliente_id` = el de la conversación y `eliminado_en is null`; de invitada, debe ser el suyo. Si no, `CHAT_PEDIDO_AJENO`.
- `_chat_registrar_mensaje(p_conversacion_id, 'tienda', <persona>, null, p_pedido_id, p_texto, p_fotos, p_visto_hasta)`. Si regresa `ok` falso, `raise exception` con su `error`.

**17 · `abrir_conversacion_panel`** → el `id` de la conversación.
- Con `p_pedido_id`: si no existe o tiene `eliminado_en`, `PEDIDO_INEXISTENTE`.
  - De cuenta: si `p_cliente_id` llega y no es el dueño, `CHAT_PEDIDO_AJENO`; si no, la de su cuenta.
  - De invitada: si `p_cliente_id` llega, `CHAT_PEDIDO_AJENO`; si no, la del pedido.
- Solo con `p_cliente_id`: si no existe en `clientes`, `CHAT_NO_EXISTE`; si existe, la de la cuenta.
- Sin los dos, `CHAT_NO_EXISTE`.
- Si no existe, la crea con `_chat_crear_conversacion`.

**18 · `marcar_leida_panel`**: si la conversación no existe, no hace nada. Si existe, bloquea y aplica la marca de la tienda con `p_hasta_id`.

**19 · `resolver_conversacion_panel`**: si no existe, `CHAT_NO_EXISTE`; ya resuelta, no cambia nada. Si no, `estado = 'resuelta'`, `resuelta_en = now()`, `resuelta_por = <persona>` y `esperando_desde = null`.

**20 · `autorizar_foto_panel`** → la ruta. Revisa la tienda apagada, después `p_mime` y `p_tamano` (`CHAT_FOTO_INVALIDA`), después bloquea la conversación (`CHAT_NO_EXISTE`) y después el tope de 50 (`CHAT_FOTOS_TOPE`). Sin cuota diaria. Inserta como la de la clienta, con `subida_por = 'tienda'` y `personal_id` = la persona.

**21 · `registrar_foto_panel`** → el `id` de la foto. Como la 11, con `subida_por = 'tienda'`, sin acceso de clienta y con `raise`: `CHAT_FOTO_INVALIDA` (sha256) → `CHAT_FOTO_VENCIDA` (sin la autorizada) → `CHAT_FOTO_INVALIDA` (el objeto).

**22 · `mensajes_de_pedido_panel`** → `{"conversacion_id": uuid|null, "mensajes": [{"id", "autor", "personal_nombre": text|null, "texto", "creado_en", "fotos": integer}]}`.
- Pedido de cuenta: la conversación de su cuenta y los mensajes marcados con ese pedido. De invitada: todos los de su conversación.
- Del más nuevo al más viejo, `limit least(greatest(coalesce(p_limite, 5), 1), 20)`.
- Si el pedido o la conversación no existen, `{"conversacion_id": null, "mensajes": []}`.


### De 5.7 · Códigos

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

### De 5.8 · Tipos, reglas, fotos, lecturas y acciones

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

**`src/lib/archivos/firma-archivo.ts`** (P3·T2) agrega al final:
```ts
/** Lo que acepta una foto del chat: las imágenes del comprobante, sin PDF (diseño 8). */
export type MimeFotoChat = Exclude<MimeComprobante, "application/pdf">;
export function esMimeFotoChat(m: string): m is MimeFotoChat;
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

De las reglas de `acciones-chat.ts` (P3·T3), la 3, que las acciones del panel repiten:

3. Argumentos, sin llamar a la base:
   - más de 3 fotos, `CHAT_FOTOS_MAXIMO`; una foto sin forma de `UUID`, `CHAT_FOTO_VENCIDA`;
   - `mime` que no pasa `esMimeFotoChat`, o `tamano` que no es entero de 1 a `TAMANO_MAXIMO`, `CHAT_FOTO_INVALIDA`;
   - `ruta` que no pasa `RUTA_FOTO`, `CHAT_FOTO_VENCIDA`;
   - `vistoHasta` y `hastaId` que no son enteros seguros ≥ 0 valen 0; `desdeId` y `antesId` que no son enteros seguros > 0 no se mandan.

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

### De 5.9 · Vista, canal, `Conversacion`, rutas de foto y lo del panel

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

**Rutas de foto.** Las tres responden como `src/app/panel/comprobantes/[id]/archivo/route.ts`: `VIGENCIA_S = 120`, `Cache-Control: no-store` en toda respuesta y 302 a la URL firmada.
- `src/app/(tienda)/pedido/[numero]/mensajes/foto/[id]/route.ts` (P3·T4): `params: Promise<{ numero: string; id: string }>`. Con el service role: `rpc("foto_clienta", { p_numero, p_token: await leerTokenPedido(numero), p_auth_uid, p_foto_id })`; con `ok`, firma la `ruta` en el depósito `mensajes`.
- `src/app/(tienda)/cuenta/mensajes/foto/[id]/route.ts` (P3·T4): `params: Promise<{ id: string }>`. Sin sesión, 404 sin llamar a la base; con sesión, `foto_clienta` con `p_numero: null` y `p_token: null`.
- `src/app/panel/mensajes/foto/[id]/route.ts` (P4·T3): con la sesión. `id` sin forma de uuid, 404; `esPersonal` falso, 403; lee `ruta` de `mensajes_fotos` con la sesión y `.not("sha256", "is", null)` (sin fila, o una foto autorizada sin `sha256`, 404) y firma con la sesión (política `mensajes_select_personal`).
- En las dos de la clienta, cualquier otra cosa (id sin forma de uuid, sin service role, `ok` falso, error de la base o de la firma) da 404.

**Del panel** (P4; sus nombres los usan solo sus tareas): `src/lib/chat/bandeja.ts` (`filtroDe`, `nombreFila`, `textoUltimo`, `cuandoFila` y, en P4·T6, `textoResuelta`), `src/app/panel/mensajes/[id]/_componentes/resolver.tsx`, `src/app/panel/_componentes/escribirle-clienta.tsx` (`{ clienteId: string | null; pedidoId: string | null }`) y `src/app/panel/pedidos/[id]/_componentes/mensajes-pedido.tsx`. Las páginas `/panel/mensajes` y `/panel/mensajes/[id]` llevan `requiereRol(["administradora", "auxiliar"])`; la de la conversación pasa `apagada={!config.pedidoConfiableActivo}`.

### De 5.10 · Permisos, menú, layout y «Hoy»

**`src/lib/auth/permisos.ts`** (P2·T4):
- la unión `Seccion` suma el renglón `  | "mensajes"` inmediatamente antes de `  | "seguridad";`;
- `PERMISOS_POR_SECCION` suma `  mensajes: ["administradora", "auxiliar"],` inmediatamente antes de `  seguridad: ["administradora"],`.

**`src/lib/panel/menu.ts`** (P4·T1):
- `  contador?: "porRevisar" | "porTransferir";` pasa a `  contador?: "porRevisar" | "porTransferir" | "sinLeer";`;
- inmediatamente antes de `  { seccion: "envios", etiqueta: "Envíos", href: "/panel/envios", icono: "🚚", grupo: "Ventas" },` va `  { seccion: "mensajes", etiqueta: "Mensajes", href: "/panel/mensajes", icono: "💬", grupo: "Ventas", contador: "sinLeer" },`;
- `const LEYENDA = { porRevisar: "por revisar", porTransferir: "por transferir" } as const;` pasa a `const LEYENDA = { porRevisar: "por revisar", porTransferir: "por transferir", sinLeer: "sin leer" } as const;`;
- `  contadores: { porRevisar: number; porTransferir: number },` pasa a `  contadores: { porRevisar: number; porTransferir: number; sinLeer: number },`;
- `BARRA` no cambia: «Mensajes» va en «Más» (diseño 5.2).

**`src/app/panel/layout.tsx`** (P4·T1):
- después de la función `contarPorTransferir` (su `}` de cierre), una gemela:
  ```ts
  /** Conversaciones con mensajes de la clienta sin leer: el contador «Mensajes» (diseño 5.2). */
  async function contarSinLeer(): Promise<number> {
    const supabase = await createClient();
    const { count, error } = await supabase
      .from("conversaciones")
      .select("id", { count: "exact", head: true })
      .not("tienda_sin_leer_desde", "is", null);
    return error ? 0 : (count ?? 0);
  }
  ```
- `  const [alertas, porTransferir] = await Promise.all([` pasa a `  const [alertas, porTransferir, sinLeer] = await Promise.all([`, y después de la línea `    admin.rol === "administradora" ? contarPorTransferir() : Promise.resolve(0),` va `    admin.rol === "almacen" ? Promise.resolve(0) : contarSinLeer(),`;
- `  const menu = menuPara(admin.rol, { porRevisar: alertas?.ok ? alertas.porRevisar : 0, porTransferir });` pasa a `  const menu = menuPara(admin.rol, { porRevisar: alertas?.ok ? alertas.porRevisar : 0, porTransferir, sinLeer });`.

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

P4·T8:
- `export function cuantoLleva(desdeIso: string, ahora: number = Date.now()): string`, gemela de `antiguedad`: «N min», «N h», «1 día» o «N días».
- `textoCaso` elige con `switch (def.caso)`: `"pedido"` → sección `pedidos` y `/panel/pedidos/<id>`; `"producto"` → `productos` y `/panel/productos/<id>/editar`; `"conversacion"` → `mensajes`, `/panel/mensajes/<id>` y el texto `el más viejo lleva ${cuantoLleva(caso.desde, ahora)}` (diseño 11). Los casos de pedido y de producto dicen lo mismo que hoy.

### De 5.12 · Ayudantes de prueba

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
/** Si el JPEG trae, antes de SOS, un APP1 «Exif» cuyo IFD0 lleva el puntero al IFD de GPS (0x8825). */
export function tieneGps(bytes: Uint8Array): boolean;
```


**E2E que crecen en varias partes.** La parte que crea un spec deja un solo `test.describe` principal. Las que siguen agregan sus `test(…)` al final de ese `describe`, inmediatamente antes de su `});` de cierre, sin tocar los que ya están.

**E2E con la tienda encendida y apagada.**
- Toda prueba que llame a `apagarTienda()` (`tests/helpers/encendido.ts`) para comprobar algo «apagado» lleva `test.skip(TIENDA_ENCENDIDA, …)` (`tests/helpers/entorno.ts`). Sin eso, la corrida nocturna (`TIENDA_ENCENDIDA=1`) la rompe, porque `apagarTienda` regresa a la configuración del globalSetup, que ya está encendida.
- Toda orden que corre los proyectos `encendido` o `encendido-movil` lleva `PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=` (G11), y su «Esperado» pide «ninguna saltada». `CRON_SECRET=desechable-chat` es el único valor desechable de todos los planes: no dispara gitleaks.
- Toda orden con `TIENDA_ENCENDIDA=1` (la pasada encendida de cualquier proyecto, como `compra-topes.dinero.spec.ts` en P3·T8 y P3·T10) lleva también `--workers 1` y `PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`. Sin ellas, el globalSetup (`tests/global-encendida.ts`, que llama a `revisarOrdenEncendida` de `tests/helpers/guardas-encendida.ts`) se niega con «No se encendió nada.» y la orden falla.

### Lo que esta parte agrega y el contrato no nombra

Lo usan solo las tareas de esta parte (5.9, «Del panel»: «sus nombres los usan solo sus tareas»).

**`src/lib/chat/bandeja.ts`** (puro, T5 y T6):
```ts
export const POR_PAGINA_BANDEJA = 25;
export const FILTROS_BANDEJA: { filtro: FiltroBandeja; etiqueta: string }[];
/** `?filtro=`: «sin_contestar» o «resueltas»; cualquier otra cosa, «todas». */
export function filtroDe(v: unknown): FiltroBandeja;
/** `/panel/mensajes` con `filtro` (si no es «todas») y `q` (si trae algo). */
export function hrefBandeja(filtro: FiltroBandeja, q: string | null): string;
/** «Foto» o «3 fotos». */
export function textoFotos(n: number): string;
/** «Ana · invitada», «Invitada», el nombre de la cuenta o «Clienta». */
export function nombreFila(f: Pick<FilaBandeja, "nombre" | "invitada">): string;
/** El principio del último mensaje; si es solo de fotos, «Foto» o «N fotos» con `soloFotos`. */
export function textoUltimo(f: Pick<FilaBandeja, "extracto" | "fotos">): { texto: string; soloFotos: boolean };
/** «espera hace 3 h» si está sin contestar; si no, la fecha y hora del último mensaje. */
export function cuandoFila(f: Pick<FilaBandeja, "esperando_desde" | "ultimo_mensaje_en">, ahora?: number): string;
/** Lo que dice la bandeja vacía. */
export function textoVacio(filtro: FiltroBandeja, q: string | null): string;
// T6
/** «Resuelta el 24/12 a las 10:15 por Luz», en hora del Centro. */
export function textoResuelta(c: Pick<ConversacionPanel["conversacion"], "resuelta_en" | "resuelta_por_nombre">): string;
```

**Componentes del panel:**
```ts
// src/app/panel/mensajes/[id]/_componentes/resolver.tsx (T6), "use client"
export function Resolver(p: { conversacionId: string }): React.JSX.Element;
// src/app/panel/_componentes/escribirle-clienta.tsx (T7), "use client"
export function destinoConversacion(id: string, pedidoId: string | null): string;
export function EscribirleClienta(p: { clienteId: string | null; pedidoId: string | null }): React.JSX.Element;
// src/app/panel/pedidos/[id]/_componentes/mensajes-pedido.tsx (T7), de servidor, sin "use client"
export function MensajesPedido(p: { datos: MensajesDePedido | null; pedidoId: string; encendida: boolean }): React.JSX.Element;
```

**`src/lib/hoy/tareas.ts`** (T8): `cuantoLleva` es `antiguedad` sin el «hace »: así las dos dicen lo mismo con las mismas cuentas.

**`tests/helpers/chat-e2e.ts`** (T10, al final): sus cinco firmas (`mensajesPanel`, `filaBandeja`, `contestarEnPanel`, `adjuntarEnPanel` y `escribeLaClienta`) ya las fija el contrato; están en la copia de 5.12 de arriba, bajo `// P4·T10`.

## Tareas

Todos los `Run:` corren desde `saskesita/`, con `export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH` antes (G9). Los `git add` y `git commit` del último paso de cada tarea corren desde la raíz del worktree (`cd ..`), con las rutas del Mapa de archivos. Antes de cada prueba de base o E2E, `npx supabase status` debe mostrar la API en 54331 y la base en 54332 (G8).

### Task 1: Menú y contador

**Files:**
- Modify: `saskesita/src/lib/panel/menu.ts`. Anclas (5.10):
  - `  contador?: "porRevisar" | "porTransferir";` (`:31`);
  - `  { seccion: "envios", etiqueta: "Envíos", href: "/panel/envios", icono: "🚚", grupo: "Ventas" },` (`:47`);
  - `const LEYENDA = { porRevisar: "por revisar", porTransferir: "por transferir" } as const;` (`:86`);
  - `  contadores: { porRevisar: number; porTransferir: number },` (`:96`).
- Modify: `saskesita/src/app/panel/layout.tsx`. Anclas (5.10):
  - el `}` que cierra `async function contarPorTransferir(): Promise<number> {` (`:36`);
  - `  const [alertas, porTransferir] = await Promise.all([` (`:52`);
  - `    admin.rol === "administradora" ? contarPorTransferir() : Promise.resolve(0),` (`:54`);
  - `  const menu = menuPara(admin.rol, { porRevisar: alertas?.ok ? alertas.porRevisar : 0, porTransferir });` (`:56`).
- Test: `saskesita/tests/unit/menu-panel.test.ts`. Anclas:
  - `const C = { porRevisar: 3, porTransferir: 1 };` (`:8`);
  - `    expect(nombres(m.grupos[1].enlaces)).toEqual(["Pedidos", "Comprobantes", "Envíos", "Reembolsos y créditos", "Clientes"]);` (`:16`);
  - `    expect(ventas.find((e) => e.etiqueta === "Pedidos")?.contador).toBeUndefined();` (`:26`);
  - `    expect(enMas).toContain("Configuración");` (`:34`);
  - el `it` de la auxiliar, `:38-43`;
  - `    expect(todos).not.toContain("Comprobantes");` (`:52`).
- Test: `saskesita/tests/unit/panel-layout-alertas.test.ts`. Anclas:
  - las tres líneas del `vi.mock("@/lib/supabase/server", …)` (`:15-18`), con el comentario de `:15`;
  - el final del archivo (después del último `});`).
- Test: `saskesita/tests/unit/caja-busqueda-panel.test.ts`. Ancla: `  createClient: async () => ({ from: () => ({ select: () => ({ eq: async () => ({ count: 0 }) }) }) }),` (`:15`).
- Test: `saskesita/tests/acceso-personal.dinero.spec.ts`. Ancla: `        ["Hoy", "Comprobantes", "Pedidos", "Envíos", "Preventas"].sort(),` (`:357`).

Los dos dobles de `createClient` y la E2E de la auxiliar se rompen con este cambio. Se arreglan aquí, como manda la regla 1 de «Si algo se rompe» del contrato.

**Interfaces:**
- Consumes: `mensajes` en `Seccion` y `PERMISOS_POR_SECCION` (P2·T4, 5.10); `conversaciones.tienda_sin_leer_desde` y su RLS de lectura para el personal (P1·T1).
- Produces: `menu.ts` y `layout.tsx` de 5.10 (`contarSinLeer`).

- [ ] **Step 1: Las pruebas que fallan**

En `saskesita/tests/unit/menu-panel.test.ts`:
- `const C = { porRevisar: 3, porTransferir: 1 };` pasa a:
  ```ts
  const C = { porRevisar: 3, porTransferir: 1, sinLeer: 2 };
  ```
- la línea de «Ventas» de la administradora pasa a:
  ```ts
      expect(nombres(m.grupos[1].enlaces)).toEqual([
        "Pedidos",
        "Comprobantes",
        "Mensajes",
        "Envíos",
        "Reembolsos y créditos",
        "Clientes",
      ]);
  ```
- inmediatamente después de `    expect(ventas.find((e) => e.etiqueta === "Pedidos")?.contador).toBeUndefined();` va:
  ```ts
      // Chat (diseño 5.2; D29): «Mensajes» con su contador «sin leer» y el 💬.
      expect(ventas.find((e) => e.etiqueta === "Mensajes")).toMatchObject({
        href: "/panel/mensajes",
        icono: "💬",
        contador: 2,
        leyenda: "sin leer",
      });
  ```
- inmediatamente después de `    expect(enMas).toContain("Configuración");` va:
  ```ts
      expect(enMas).toContain("Mensajes");
  ```
- el `it` de la auxiliar (`:38-43`) completo pasa a:
  ```ts
    it("barra de la auxiliar: Hoy · Comprobantes · Pedidos · Envíos, y «Más» con Mensajes y Preventas", () => {
      const m = menuPara("auxiliar", C);
      expect(nombres(m.barra)).toEqual(["Hoy", "Comprobantes", "Pedidos", "Envíos"]);
      // Chat (diseño 5.2): la barra ya está llena; «Mensajes» va en «Más», con su contador.
      expect(m.mas.map((g) => g.titulo)).toEqual(["Ventas", "Catálogo"]);
      expect(m.mas.flatMap((g) => nombres(g.enlaces))).toEqual(["Mensajes", "Preventas"]);
      expect(m.mas[0].enlaces[0]).toMatchObject({ contador: 2, leyenda: "sin leer" });
    });
  ```
- inmediatamente después de `    expect(todos).not.toContain("Comprobantes");` va:
  ```ts
      expect(todos).not.toContain("Mensajes");
  ```

En `saskesita/tests/unit/panel-layout-alertas.test.ts`, el comentario y el `vi.mock` de `@/lib/supabase/server` (`:15-18`) pasan a:

```ts
// El contador de reembolsos por transferir (solo la administradora) lee `compensaciones` con `.eq(…)`; el de
// «Mensajes» (administradora y auxiliar), `conversaciones` con `.not(…)` (chat, diseño 5.2).
const sinLeer = vi.hoisted(() => ({ tablas: [] as string[], count: 4 as number | null, error: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (tabla: string) => {
      sinLeer.tablas.push(tabla);
      return {
        select: () => ({
          eq: async () => ({ count: 0, error: null }),
          not: async () => ({ count: sinLeer.count, error: sinLeer.error }),
        }),
      };
    },
  }),
}));
```

Y al final del archivo:

```ts

describe("layout del panel · el contador «Mensajes» (chat, diseño 5.2; D29)", () => {
  /** Los grupos que el layout le pasa a NavPanel. */
  function gruposDelMenu(nodo: unknown): GrupoMenu[] | null {
    if (Array.isArray(nodo)) {
      for (const n of nodo) {
        const r = gruposDelMenu(n);
        if (r) return r;
      }
      return null;
    }
    if (!nodo || typeof nodo !== "object") return null;
    const n = nodo as { props?: { grupos?: GrupoMenu[]; children?: unknown } };
    return n.props?.grupos ?? gruposDelMenu(n.props?.children);
  }
  async function mensajesDe(rol: "administradora" | "auxiliar" | "almacen") {
    m.obtenerUsuarioAdmin.mockResolvedValue({ activo: true, rol, nombre: "A" });
    const grupos = gruposDelMenu(await LayoutPanel({ children: null })) ?? [];
    return grupos.flatMap((g) => g.enlaces).find((e) => e.etiqueta === "Mensajes");
  }

  beforeEach(() => {
    sinLeer.tablas.length = 0;
    sinLeer.count = 4;
    sinLeer.error = null;
    m.leerAlertasPanel.mockResolvedValue({ ok: true, alertas: [], porRevisar: 0 });
  });

  it("la administradora y la auxiliar ven cuántas conversaciones tienen mensajes sin leer", async () => {
    for (const rol of ["administradora", "auxiliar"] as const) {
      sinLeer.tablas.length = 0;
      expect(await mensajesDe(rol), rol).toMatchObject({ href: "/panel/mensajes", contador: 4, leyenda: "sin leer" });
      expect(sinLeer.tablas, rol).toContain("conversaciones");
    }
  });

  it("si la lectura falla, el contador vale 0 (como el de por transferir)", async () => {
    sinLeer.count = null;
    sinLeer.error = { message: "timeout" };
    expect(await mensajesDe("auxiliar")).toMatchObject({ contador: 0 });
  });

  it("el almacén no tiene «Mensajes» ni consulta las conversaciones", async () => {
    expect(await mensajesDe("almacen")).toBeUndefined();
    expect(sinLeer.tablas).not.toContain("conversaciones");
  });
});
```

En los `import` del principio de `panel-layout-alertas.test.ts`, después de `import { BannerAlertas } from "@/app/panel/_componentes/banner-alertas";`, va:

```ts
import type { GrupoMenu } from "@/lib/panel/menu";
```

En `saskesita/tests/unit/caja-busqueda-panel.test.ts`, la línea del ancla pasa a:

```ts
  createClient: async () => ({
    from: () => ({ select: () => ({ eq: async () => ({ count: 0 }), not: async () => ({ count: 0 }) }) }),
  }),
```

y el comentario de la línea de arriba (`// El contador de reembolsos por transferir (solo la administradora) lee `compensaciones`.`) pasa a `// Los contadores del menú: reembolsos por transferir (`compensaciones`) y «Mensajes» (`conversaciones`).`.

En `saskesita/tests/acceso-personal.dinero.spec.ts`, la línea del ancla pasa a:

```ts
        ["Hoy", "Comprobantes", "Pedidos", "Mensajes", "Envíos", "Preventas"].sort(),
```

- [ ] **Step 2: Correrlas y verlas fallar**

Run: `npx vitest run --project unit tests/unit/menu-panel.test.ts tests/unit/panel-layout-alertas.test.ts tests/unit/caja-busqueda-panel.test.ts`
Expected: FAIL.
- `menu-panel.test.ts`: cuatro pruebas, la primera con `expected [ 'Pedidos', 'Comprobantes', 'Envíos', … ] to deeply equal [ 'Pedidos', 'Comprobantes', 'Mensajes', … ]`.
- `panel-layout-alertas.test.ts`: las dos primeras del `describe` nuevo, con `expected undefined to match object { href: '/panel/mensajes', … }`. La del almacén pasa.
- `caja-busqueda-panel.test.ts` pasa: con el doble nuevo no cambia nada.

- [ ] **Step 3: El código mínimo**

En `saskesita/src/lib/panel/menu.ts`:
- `  contador?: "porRevisar" | "porTransferir";` pasa a:
  ```ts
    contador?: "porRevisar" | "porTransferir" | "sinLeer";
  ```
- inmediatamente antes de `  { seccion: "envios", etiqueta: "Envíos", href: "/panel/envios", icono: "🚚", grupo: "Ventas" },` va:
  ```ts
    { seccion: "mensajes", etiqueta: "Mensajes", href: "/panel/mensajes", icono: "💬", grupo: "Ventas", contador: "sinLeer" },
  ```
- `const LEYENDA = { porRevisar: "por revisar", porTransferir: "por transferir" } as const;` pasa a:
  ```ts
  const LEYENDA = { porRevisar: "por revisar", porTransferir: "por transferir", sinLeer: "sin leer" } as const;
  ```
- `  contadores: { porRevisar: number; porTransferir: number },` pasa a:
  ```ts
    contadores: { porRevisar: number; porTransferir: number; sinLeer: number },
  ```
- `BARRA` no cambia.

En `saskesita/src/app/panel/layout.tsx`:
- inmediatamente después del `}` que cierra `contarPorTransferir`, una línea en blanco y:
  ```ts
  /** Conversaciones con mensajes de la clienta sin leer: el contador «Mensajes» (diseño 5.2). */
  async function contarSinLeer(): Promise<number> {
    const supabase = await createClient();
    const { count, error } = await supabase
      .from("conversaciones")
      .select("id", { count: "exact", head: true })
      .not("tienda_sin_leer_desde", "is", null);
    return error ? 0 : (count ?? 0);
  }
  ```
- `  const [alertas, porTransferir] = await Promise.all([` pasa a:
  ```ts
    const [alertas, porTransferir, sinLeer] = await Promise.all([
  ```
- inmediatamente después de `    admin.rol === "administradora" ? contarPorTransferir() : Promise.resolve(0),` va:
  ```ts
      admin.rol === "almacen" ? Promise.resolve(0) : contarSinLeer(),
  ```
- `  const menu = menuPara(admin.rol, { porRevisar: alertas?.ok ? alertas.porRevisar : 0, porTransferir });` pasa a:
  ```ts
    const menu = menuPara(admin.rol, { porRevisar: alertas?.ok ? alertas.porRevisar : 0, porTransferir, sinLeer });
  ```

- [ ] **Step 4: Correrlas y verlas pasar**

Run: `npx vitest run --project unit tests/unit/menu-panel.test.ts tests/unit/panel-layout-alertas.test.ts tests/unit/caja-busqueda-panel.test.ts`
Expected: PASS, las 6 de `menu-panel`, las 9 de `panel-layout-alertas` (6 de antes y 3 nuevas) y todas las de `caja-busqueda-panel`.

Run: `npx tsc --noEmit && npx eslint src/lib/panel/menu.ts src/app/panel/layout.tsx tests/unit/menu-panel.test.ts tests/unit/panel-layout-alertas.test.ts tests/unit/caja-busqueda-panel.test.ts tests/acceso-personal.dinero.spec.ts`
Expected: sin errores.

Run: `npx playwright test -c playwright.fase7a.config.ts --project dinero --workers 1 tests/acceso-personal.dinero.spec.ts -g "la auxiliar: su menú"`
Expected: PASS. El menú de la auxiliar ya trae «Mensajes»: el permiso es de P2·T4 y la entrada, de esta tarea.

- [ ] **Step 5: Commit**

```bash
git add saskesita/src/lib/panel/menu.ts saskesita/src/app/panel/layout.tsx saskesita/tests/unit/menu-panel.test.ts saskesita/tests/unit/panel-layout-alertas.test.ts saskesita/tests/unit/caja-busqueda-panel.test.ts saskesita/tests/acceso-personal.dinero.spec.ts
git commit -m "$(cat <<'MSG'
feat(chat): «Mensajes» en el menú del panel con su contador sin leer

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 2: Acciones y lecturas del panel

**Files:**
- Create: `saskesita/src/lib/datos/acciones-chat-panel.ts`
- Modify: `saskesita/src/lib/chat/leer.ts`. Anclas:
  - la línea `import type { ChatDeMiPedido, PaginaClienta } from "@/lib/chat/tipos";` (la deja P3·T3);
  - el final del archivo (sección 6 del contrato: «Al final»).
- Create: `saskesita/tests/contract/acciones-chat-panel.test.ts` (un `describe` por tarea; P6·T6 agrega un `describe` al final, contrato §6)

**Interfaces:**
- Consumes:
  - las funciones 14 a 22 de 5.2 y 5.3 (P1·T4) y sus tipos de `src/types/supabase.ts`;
  - `ConversacionPanel`, `Bandeja`, `FiltroBandeja` y `MensajesDePedido` (`tipos.ts`, P1·T2);
  - `MAX_FOTOS_MENSAJE`, `RUTA_FOTO`, `UUID` y `normalizarTextoChat` (`reglas.ts`, P1·T2);
  - `esMimeFotoChat` y `TAMANO_MAXIMO` (`firma-archivo.ts`, P3·T2) y `revisarFotoSubida` (`fotos-servidor.ts`, P3·T2);
  - `resolverRpc`, `fallo`, `esPersonal` y `ResultadoPanel` (`src/lib/datos/resultado-panel.ts:16`, `:25`, `:63`, `:83`);
  - `exigirMismoOrigen` (`src/lib/seguridad/origen.ts:10`), `crearClienteAdmin`, `createClient`, `capturarError` (`src/lib/observabilidad.ts:27`) y `codigoDe` (`src/lib/errores/codigos.ts:258`).
- Produces: las siete acciones de `acciones-chat-panel.ts` y `leerBandeja`, `leerConversacionPanel` y `mensajesDePedidoPanel` de `leer.ts` (5.8).

- [ ] **Step 1: La prueba que falla**

Crear `saskesita/tests/contract/acciones-chat-panel.test.ts`:

```ts
/**
 * Contrato de las acciones del chat del panel y de las lecturas del panel de leer.ts (diseño 5.3, 5.4, 7.4 y 8;
 * contrato 5.8). Sin base: la sesión, el service role, el depósito y la revisión de la foto son dobles.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  createClient: vi.fn(),
  crearClienteAdmin: vi.fn(),
  exigirMismoOrigen: vi.fn(),
  revisarFotoSubida: vi.fn(),
  capturarError: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: m.crearClienteAdmin }));
vi.mock("@/lib/seguridad/origen", () => ({ exigirMismoOrigen: m.exigirMismoOrigen }));
vi.mock("@/lib/chat/fotos-servidor", () => ({ revisarFotoSubida: m.revisarFotoSubida }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: vi.fn() }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: m.capturarError }));
// leer.ts también trae lo de la clienta (P3·T3): la cookie y la sesión no se usan aquí.
vi.mock("@/lib/acceso/cookie", () => ({ leerTokenPedido: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ obtenerUsuario: vi.fn() }));

import {
  abrirConversacionAction,
  confirmarFotoPanelAction,
  enviarMensajePanelAction,
  leerConversacionPanelAction,
  marcarLeidaPanelAction,
  prepararFotoPanelAction,
  resolverConversacionAction,
} from "@/lib/datos/acciones-chat-panel";
import { leerBandeja, leerConversacionPanel, mensajesDePedidoPanel } from "@/lib/chat/leer";
import type { ConversacionPanel } from "@/lib/chat/tipos";
import { mensajeDeError } from "@/lib/errores/codigos";
import { clienteFalso, servicioFalso } from "../helpers/panel-falso";

const CONV = "11111111-1111-4111-8111-111111111111";
const OTRA = "22222222-2222-4222-8222-222222222222";
const PEDIDO = "33333333-3333-4333-8333-333333333333";
const CLIENTA = "44444444-4444-4444-8444-444444444444";
const FOTO = "55555555-5555-4555-8555-555555555555";
const RUTA = `${CONV}/${FOTO}.jpg`;
const SHA = "ab".repeat(32);

const CONVERSACION: ConversacionPanel = {
  conversacion: {
    id: CONV,
    estado: "abierta",
    resuelta_en: null,
    resuelta_por_nombre: null,
    creada_en: "2026-12-24T16:00:00Z",
    ultimo_mensaje_en: "2026-12-24T16:05:00Z",
    ultimo_autor: "clienta",
    esperando_desde: "2026-12-24T16:05:00Z",
    sin_leer: true,
    tienda_leyo_hasta: 0,
    fotos_usadas: 0,
  },
  clienta: { nombre: "Ana", email: "ana@saskesita.test", telefono: null, cliente_id: CLIENTA, invitada: false },
  pedidos: [],
  mensajes: [],
  hay_anteriores: false,
};

/** La sesión de la prueba: responde las RPC por nombre (es_personal = true por omisión). */
function sesion(rpcs: Parameters<typeof clienteFalso>[0] = {}) {
  const sb = clienteFalso(rpcs);
  m.createClient.mockResolvedValue(sb);
  return sb;
}
const llamadas = (sb: ReturnType<typeof clienteFalso>, nombre: string) =>
  sb.rpc.mock.calls.filter(([n]) => n === nombre).map(([, args]) => args);

beforeEach(() => {
  vi.clearAllMocks();
  m.exigirMismoOrigen.mockResolvedValue(undefined);
});

describe("acciones del chat del panel (P4·T2)", () => {
  it("cada acción revisa el origen antes que nada", async () => {
    m.exigirMismoOrigen.mockRejectedValue(new Error("ORIGEN_INVALIDO"));
    const todas = [
      () => leerConversacionPanelAction({ id: CONV }),
      () => enviarMensajePanelAction({ conversacionId: CONV, pedidoId: null, texto: "Hola", fotos: [], vistoHasta: 0 }),
      () => abrirConversacionAction({ clienteId: CLIENTA, pedidoId: null }),
      () => marcarLeidaPanelAction({ conversacionId: CONV, hastaId: 1 }),
      () => resolverConversacionAction(CONV),
      () => prepararFotoPanelAction({ conversacionId: CONV, mime: "image/jpeg", tamano: 10 }),
      () => confirmarFotoPanelAction({ conversacionId: CONV, ruta: RUTA }),
    ];
    for (const accion of todas) await expect(accion()).rejects.toThrow("ORIGEN_INVALIDO");
    expect(m.exigirMismoOrigen).toHaveBeenCalledTimes(7);
    expect(m.createClient).not.toHaveBeenCalled();
  });

  it("un argumento sin forma da su código de negocio sin llamar a la base (D37)", async () => {
    const casos: [Promise<{ ok: boolean; codigo?: string }>, string][] = [
      [leerConversacionPanelAction({ id: "no-es-uuid" }), "CHAT_NO_EXISTE"],
      [enviarMensajePanelAction({ conversacionId: "x", pedidoId: null, texto: "a", fotos: [], vistoHasta: 0 }), "CHAT_NO_EXISTE"],
      [enviarMensajePanelAction({ conversacionId: CONV, pedidoId: "x", texto: "a", fotos: [], vistoHasta: 0 }), "PEDIDO_INEXISTENTE"],
      [
        enviarMensajePanelAction({ conversacionId: CONV, pedidoId: null, texto: "", fotos: [FOTO, FOTO, FOTO, FOTO], vistoHasta: 0 }),
        "CHAT_FOTOS_MAXIMO",
      ],
      [enviarMensajePanelAction({ conversacionId: CONV, pedidoId: null, texto: "", fotos: ["x"], vistoHasta: 0 }), "CHAT_FOTO_VENCIDA"],
      [abrirConversacionAction({ clienteId: null, pedidoId: null }), "CHAT_NO_EXISTE"],
      [abrirConversacionAction({ clienteId: "x", pedidoId: null }), "PEDIDO_INEXISTENTE"],
      [abrirConversacionAction({ clienteId: null, pedidoId: "x" }), "PEDIDO_INEXISTENTE"],
      [marcarLeidaPanelAction({ conversacionId: "x", hastaId: 1 }), "CHAT_NO_EXISTE"],
      [resolverConversacionAction("x"), "CHAT_NO_EXISTE"],
      [prepararFotoPanelAction({ conversacionId: "x", mime: "image/jpeg", tamano: 10 }), "CHAT_NO_EXISTE"],
      [prepararFotoPanelAction({ conversacionId: CONV, mime: "application/pdf", tamano: 10 }), "CHAT_FOTO_INVALIDA"],
      [prepararFotoPanelAction({ conversacionId: CONV, mime: "image/jpeg", tamano: 0 }), "CHAT_FOTO_INVALIDA"],
      [prepararFotoPanelAction({ conversacionId: CONV, mime: "image/jpeg", tamano: 1.5 }), "CHAT_FOTO_INVALIDA"],
      [prepararFotoPanelAction({ conversacionId: CONV, mime: "image/jpeg", tamano: 5 * 1024 * 1024 + 1 }), "CHAT_FOTO_INVALIDA"],
      [confirmarFotoPanelAction({ conversacionId: "x", ruta: RUTA }), "CHAT_NO_EXISTE"],
      [confirmarFotoPanelAction({ conversacionId: CONV, ruta: "../x.jpg" }), "CHAT_FOTO_VENCIDA"],
      [confirmarFotoPanelAction({ conversacionId: CONV, ruta: `${OTRA}/${FOTO}.jpg` }), "CHAT_FOTO_VENCIDA"],
    ];
    for (const [r, codigo] of casos) expect(await r, codigo).toEqual({ ok: false, codigo, error: mensajeDeError(codigo) });
    expect(m.createClient).not.toHaveBeenCalled();
    expect(m.crearClienteAdmin).not.toHaveBeenCalled();
  });

  it("leerConversacionPanelAction: conversacion_panel con la sesión y solo las páginas válidas (D15)", async () => {
    const sb = sesion({ conversacion_panel: { data: CONVERSACION, error: null } });
    expect(await leerConversacionPanelAction({ id: CONV, desdeId: 7 })).toEqual({ ok: true, datos: CONVERSACION });
    await leerConversacionPanelAction({ id: CONV, antesId: 3 });
    await leerConversacionPanelAction({ id: CONV, desdeId: 0, antesId: -1 });
    await leerConversacionPanelAction({ id: CONV, desdeId: 2.5 });
    expect(llamadas(sb, "conversacion_panel")).toEqual([
      { p_id: CONV, p_desde_id: 7 },
      { p_id: CONV, p_antes_id: 3 },
      { p_id: CONV },
      { p_id: CONV },
    ]);
  });

  it("enviarMensajePanelAction: manda el texto normalizado (el vacío no se rechaza) y regresa el id del mensaje", async () => {
    const sb = sesion({ enviar_mensaje_panel: { data: 41, error: null } });
    expect(
      await enviarMensajePanelAction({
        conversacionId: CONV,
        pedidoId: PEDIDO,
        texto: "  Hola\r\nAna\u0000  ",
        fotos: [FOTO],
        vistoHasta: 12,
      }),
    ).toEqual({ ok: true, datos: { mensajeId: 41 } });
    await enviarMensajePanelAction({ conversacionId: CONV, pedidoId: null, texto: "", fotos: [FOTO], vistoHasta: -3 });
    expect(llamadas(sb, "enviar_mensaje_panel")).toEqual([
      { p_conversacion_id: CONV, p_pedido_id: PEDIDO, p_texto: "Hola\nAna", p_fotos: [FOTO], p_visto_hasta: 12 },
      { p_conversacion_id: CONV, p_pedido_id: null, p_texto: "", p_fotos: [FOTO], p_visto_hasta: 0 },
    ]);
  });

  it("un error de la base llega con su código y su texto", async () => {
    sesion({ enviar_mensaje_panel: { data: null, error: { message: "CHAT_PEDIDO_AJENO" } } });
    expect(
      await enviarMensajePanelAction({ conversacionId: CONV, pedidoId: PEDIDO, texto: "Hola", fotos: [], vistoHasta: 0 }),
    ).toEqual({ ok: false, codigo: "CHAT_PEDIDO_AJENO", error: mensajeDeError("CHAT_PEDIDO_AJENO") });
    sesion({ resolver_conversacion_panel: { data: null, error: { message: "ROL_INSUFICIENTE" } } });
    expect(await resolverConversacionAction(CONV)).toMatchObject({ ok: false, codigo: "ROL_INSUFICIENTE" });
  });

  it("abrirConversacionAction: abrir_conversacion_panel y regresa el id, sin redirigir (D17)", async () => {
    const sb = sesion({ abrir_conversacion_panel: { data: CONV, error: null } });
    expect(await abrirConversacionAction({ clienteId: null, pedidoId: PEDIDO })).toEqual({ ok: true, datos: { id: CONV } });
    expect(await abrirConversacionAction({ clienteId: CLIENTA, pedidoId: null })).toEqual({ ok: true, datos: { id: CONV } });
    expect(llamadas(sb, "abrir_conversacion_panel")).toEqual([
      { p_cliente_id: null, p_pedido_id: PEDIDO },
      { p_cliente_id: CLIENTA, p_pedido_id: null },
    ]);
  });

  it("marcarLeidaPanelAction y resolverConversacionAction regresan datos nulos", async () => {
    const sb = sesion({
      marcar_leida_panel: { data: null, error: null },
      resolver_conversacion_panel: { data: null, error: null },
    });
    expect(await marcarLeidaPanelAction({ conversacionId: CONV, hastaId: 9 })).toEqual({ ok: true, datos: null });
    expect(await marcarLeidaPanelAction({ conversacionId: CONV, hastaId: 1.5 })).toEqual({ ok: true, datos: null });
    expect(await resolverConversacionAction(CONV)).toEqual({ ok: true, datos: null });
    expect(llamadas(sb, "marcar_leida_panel")).toEqual([
      { p_conversacion_id: CONV, p_hasta_id: 9 },
      { p_conversacion_id: CONV, p_hasta_id: 0 },
    ]);
    expect(llamadas(sb, "resolver_conversacion_panel")).toEqual([{ p_conversacion_id: CONV }]);
  });

  describe("prepararFotoPanelAction (diseño 8)", () => {
    it("revisa el rol con la sesión, autoriza con la sesión y firma con el service role la ruta que da la base", async () => {
      const sb = sesion({ autorizar_foto_panel: { data: RUTA, error: null } });
      const servicio = servicioFalso();
      m.crearClienteAdmin.mockReturnValue(servicio.cliente);
      expect(await prepararFotoPanelAction({ conversacionId: CONV, mime: "image/jpeg", tamano: 1000 })).toEqual({
        ok: true,
        datos: { ruta: RUTA, token: "tok" },
      });
      expect(sb.rpc.mock.calls.map(([n]) => n)).toEqual(["es_personal", "autorizar_foto_panel"]);
      expect(llamadas(sb, "es_personal")).toEqual([{ p_roles: ["administradora", "auxiliar"] }]);
      expect(llamadas(sb, "autorizar_foto_panel")).toEqual([
        { p_conversacion_id: CONV, p_mime: "image/jpeg", p_tamano: 1000 },
      ]);
      expect(servicio.cliente.storage.from).toHaveBeenCalledWith("mensajes");
      expect(servicio.bucket.createSignedUploadUrl).toHaveBeenCalledWith(RUTA, { upsert: false });
    });

    it("sin el rol no crea el service role ni autoriza", async () => {
      const sb = sesion({ es_personal: { data: false, error: null } });
      expect(await prepararFotoPanelAction({ conversacionId: CONV, mime: "image/png", tamano: 10 })).toMatchObject({
        ok: false,
        codigo: "ROL_INSUFICIENTE",
      });
      expect(m.crearClienteAdmin).not.toHaveBeenCalled();
      expect(llamadas(sb, "autorizar_foto_panel")).toEqual([]);
    });

    it("sin service role no autoriza (la foto no cuenta)", async () => {
      const sb = sesion();
      m.crearClienteAdmin.mockReturnValue(null);
      expect(await prepararFotoPanelAction({ conversacionId: CONV, mime: "image/webp", tamano: 10 })).toMatchObject({
        ok: false,
        codigo: "SOLO_SERVIDOR",
      });
      expect(llamadas(sb, "autorizar_foto_panel")).toEqual([]);
    });

    it("un error de la base no firma; una firma que falla va a Sentry y da ERROR_DESCONOCIDO", async () => {
      sesion({ autorizar_foto_panel: { data: null, error: { message: "CHAT_FOTOS_TOPE" } } });
      const servicio = servicioFalso();
      m.crearClienteAdmin.mockReturnValue(servicio.cliente);
      expect(await prepararFotoPanelAction({ conversacionId: CONV, mime: "image/jpeg", tamano: 10 })).toMatchObject({
        ok: false,
        codigo: "CHAT_FOTOS_TOPE",
      });
      expect(servicio.bucket.createSignedUploadUrl).not.toHaveBeenCalled();

      sesion({ autorizar_foto_panel: { data: RUTA, error: null } });
      m.crearClienteAdmin.mockReturnValue(servicioFalso(undefined, { firma: true }).cliente);
      expect(await prepararFotoPanelAction({ conversacionId: CONV, mime: "image/jpeg", tamano: 10 })).toMatchObject({
        ok: false,
        codigo: "ERROR_DESCONOCIDO",
      });
      expect(m.capturarError).toHaveBeenCalledWith(
        "chat.panel.foto.firma",
        { message: "Storage caído" },
        { conversacionId: CONV },
      );
    });
  });

  describe("confirmarFotoPanelAction (diseño 8)", () => {
    it("revisa los bytes con el service role y registra con la sesión", async () => {
      const sb = sesion({ registrar_foto_panel: { data: FOTO, error: null } });
      const servicio = servicioFalso();
      m.crearClienteAdmin.mockReturnValue(servicio.cliente);
      m.revisarFotoSubida.mockResolvedValue({ ok: true, sha256: SHA, mime: "image/jpeg", tamano: 100 });
      expect(await confirmarFotoPanelAction({ conversacionId: CONV, ruta: RUTA })).toEqual({
        ok: true,
        datos: { fotoId: FOTO },
      });
      expect(m.revisarFotoSubida).toHaveBeenCalledWith(servicio.cliente, RUTA);
      expect(llamadas(sb, "registrar_foto_panel")).toEqual([{ p_conversacion_id: CONV, p_ruta: RUTA, p_sha256: SHA }]);
    });

    it("una foto que no pasa da CHAT_FOTO_INVALIDA sin registrar; sin el rol no baja nada", async () => {
      let sb = sesion();
      m.crearClienteAdmin.mockReturnValue(servicioFalso().cliente);
      m.revisarFotoSubida.mockResolvedValue({ ok: false });
      expect(await confirmarFotoPanelAction({ conversacionId: CONV, ruta: RUTA })).toMatchObject({
        ok: false,
        codigo: "CHAT_FOTO_INVALIDA",
      });
      expect(llamadas(sb, "registrar_foto_panel")).toEqual([]);

      m.revisarFotoSubida.mockClear();
      sb = sesion({ es_personal: { data: false, error: null } });
      expect(await confirmarFotoPanelAction({ conversacionId: CONV, ruta: RUTA })).toMatchObject({
        ok: false,
        codigo: "ROL_INSUFICIENTE",
      });
      expect(m.revisarFotoSubida).not.toHaveBeenCalled();
      expect(llamadas(sb, "registrar_foto_panel")).toEqual([]);
    });
  });

  it("sin after(), updateTag, revalidateTag, redirect ni router.refresh, y cada RPC con su nombre literal (G16, G23, G25)", () => {
    const fuente = readFileSync(join(process.cwd(), "src/lib/datos/acciones-chat-panel.ts"), "utf8");
    expect(fuente).not.toMatch(/\bafter\(|updateTag|revalidateTag|redirect\(|router\.refresh/);
    for (const nombre of [
      "conversacion_panel",
      "enviar_mensaje_panel",
      "abrir_conversacion_panel",
      "marcar_leida_panel",
      "resolver_conversacion_panel",
      "autorizar_foto_panel",
      "registrar_foto_panel",
    ]) {
      expect(fuente, nombre).toContain(`.rpc("${nombre}"`);
    }
  });
});

describe("lecturas del panel en leer.ts (P4·T2)", () => {
  const FILA = {
    id: CONV,
    nombre: "Ana",
    invitada: false,
    pedido_numero: null,
    extracto: "Hola",
    fotos: 0,
    ultimo_autor: "clienta",
    ultimo_mensaje_en: "2026-12-24T16:05:00Z",
    esperando_desde: "2026-12-24T16:05:00Z",
    sin_leer: true,
    estado: "abierta",
  };

  it("leerBandeja: bandeja_mensajes_panel con el filtro, la página y la búsqueda si la hay", async () => {
    const sb = sesion({ bandeja_mensajes_panel: { data: { total: 1, filas: [FILA] }, error: null } });
    expect(await leerBandeja("sin_contestar", "ana", 2)).toEqual({ total: 1, filas: [FILA] });
    await leerBandeja("todas", null, 1);
    expect(llamadas(sb, "bandeja_mensajes_panel")).toEqual([
      { p_filtro: "sin_contestar", p_pagina: 2, p_q: "ana" },
      { p_filtro: "todas", p_pagina: 1 },
    ]);
  });

  it("leerBandeja: un error da null y va a Sentry", async () => {
    sesion({ bandeja_mensajes_panel: { data: null, error: { message: "timeout" } } });
    expect(await leerBandeja("todas", null, 1)).toBeNull();
    expect(m.capturarError).toHaveBeenCalledWith("chat.panel.bandeja_mensajes_panel", { message: "timeout" }, {});
  });

  it("leerConversacionPanel: solo p_id; CHAT_NO_EXISTE da null sin Sentry; otro error, null con Sentry", async () => {
    expect(await leerConversacionPanel("no-es-uuid")).toBeNull();
    expect(m.createClient).not.toHaveBeenCalled();

    const sb = sesion({ conversacion_panel: { data: CONVERSACION, error: null } });
    expect(await leerConversacionPanel(CONV)).toEqual(CONVERSACION);
    expect(llamadas(sb, "conversacion_panel")).toEqual([{ p_id: CONV }]);
    expect(llamadas(sb, "marcar_leida_panel")).toEqual([]);

    sesion({ conversacion_panel: { data: null, error: { message: "CHAT_NO_EXISTE" } } });
    expect(await leerConversacionPanel(CONV)).toBeNull();
    expect(m.capturarError).not.toHaveBeenCalled();

    sesion({ conversacion_panel: { data: null, error: { message: "timeout" } } });
    expect(await leerConversacionPanel(CONV)).toBeNull();
    expect(m.capturarError).toHaveBeenCalledWith("chat.panel.conversacion_panel", { message: "timeout" }, {});
  });

  it("mensajesDePedidoPanel: los 5 más recientes; un error da null y va a Sentry", async () => {
    const datos = { conversacion_id: CONV, mensajes: [] };
    const sb = sesion({ mensajes_de_pedido_panel: { data: datos, error: null } });
    expect(await mensajesDePedidoPanel(PEDIDO)).toEqual(datos);
    expect(llamadas(sb, "mensajes_de_pedido_panel")).toEqual([{ p_pedido_id: PEDIDO, p_limite: 5 }]);

    sesion({ mensajes_de_pedido_panel: { data: null, error: { message: "timeout" } } });
    expect(await mensajesDePedidoPanel(PEDIDO)).toBeNull();
    expect(m.capturarError).toHaveBeenCalledWith("chat.panel.mensajes_de_pedido_panel", { message: "timeout" }, {});
  });
});
```

- [ ] **Step 2: Correrla y verla fallar**

Run: `npx vitest run --project contract tests/contract/acciones-chat-panel.test.ts`
Expected: FAIL al cargar, con `Failed to resolve import "@/lib/datos/acciones-chat-panel"`.

- [ ] **Step 3: El código mínimo**

Crear `saskesita/src/lib/datos/acciones-chat-panel.ts`:

```ts
"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { esMimeFotoChat, TAMANO_MAXIMO } from "@/lib/archivos/firma-archivo";
import { revisarFotoSubida } from "@/lib/chat/fotos-servidor";
import { MAX_FOTOS_MENSAJE, normalizarTextoChat, RUTA_FOTO, UUID } from "@/lib/chat/reglas";
import type { ConversacionPanel } from "@/lib/chat/tipos";
import { capturarError } from "@/lib/observabilidad";
import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { esPersonal, fallo, resolverRpc, type ResultadoPanel } from "./resultado-panel";

/**
 * Server Actions del chat en el panel (diseño 7.4 y 8; contrato 5.8). Van con la sesión del personal: cada
 * función de la base revisa el rol y la tienda apagada. Aquí solo se revisa la forma de los argumentos antes de
 * llamar a la base (D37). Sin trabajo diferido ni invalidación de caché (G16; la prueba de fuente busca esos
 * nombres, por eso no se escriben aquí): el chat lee cada 10 s y la bandeja de avisos manda los correos a los
 * 15 minutos. Ninguna redirige (D17): «Escribirle a la clienta»
 * navega con `window.location.assign` y «Marcar como resuelta» recarga con `useAccionPanel` (G23).
 */

// Estas RPC aceptan null en el parámetro; el tipo generado no lo refleja (como acciones-compensaciones.ts).
const NULO = null as unknown as string;

const esUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
/** Un entero seguro mayor o igual a 0; si no, 0 (las marcas de lo visto y lo leído). */
const marca = (n: unknown): number => (typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : 0);
/** Un entero seguro mayor que 0; si no, nada (las páginas, D15). */
const idDePagina = (n: unknown): number | undefined =>
  typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : undefined;

/** Hasta 3 fotos, cada una con forma de uuid: las reglas de la clienta (5.8, regla 3). */
function revisarFotos(fotos: unknown): { ok: true; fotos: string[] } | ReturnType<typeof fallo> {
  const lista: unknown[] = Array.isArray(fotos) ? fotos : [];
  if (lista.length > MAX_FOTOS_MENSAJE) return fallo("CHAT_FOTOS_MAXIMO");
  if (!lista.every(esUuid)) return fallo("CHAT_FOTO_VENCIDA");
  return { ok: true, fotos: lista as string[] };
}

export async function leerConversacionPanelAction(e: {
  id: string;
  desdeId?: number;
  antesId?: number;
}): Promise<ResultadoPanel<ConversacionPanel>> {
  await exigirMismoOrigen();
  if (!esUuid(e.id)) return fallo("CHAT_NO_EXISTE");
  const desde = idDePagina(e.desdeId);
  const antes = idDePagina(e.antesId);
  const supabase = await createClient();
  return resolverRpc<ConversacionPanel>(
    await supabase.rpc("conversacion_panel", {
      p_id: e.id,
      ...(desde !== undefined ? { p_desde_id: desde } : {}),
      ...(antes !== undefined ? { p_antes_id: antes } : {}),
    }),
  );
}

export async function enviarMensajePanelAction(e: {
  conversacionId: string;
  pedidoId: string | null;
  texto: string;
  fotos: string[];
  vistoHasta: number;
}): Promise<ResultadoPanel<{ mensajeId: number }>> {
  await exigirMismoOrigen();
  if (!esUuid(e.conversacionId)) return fallo("CHAT_NO_EXISTE");
  if (e.pedidoId != null && !esUuid(e.pedidoId)) return fallo("PEDIDO_INEXISTENTE");
  const fotos = revisarFotos(e.fotos);
  if (!fotos.ok) return fotos;
  const supabase = await createClient();
  const r = resolverRpc<number>(
    await supabase.rpc("enviar_mensaje_panel", {
      p_conversacion_id: e.conversacionId,
      p_pedido_id: e.pedidoId ?? NULO,
      // Postgres no guarda \u0000 y la RPC fallaría (diseño 7.4). El vacío lo decide la base.
      p_texto: normalizarTextoChat(typeof e.texto === "string" ? e.texto : ""),
      p_fotos: fotos.fotos,
      p_visto_hasta: marca(e.vistoHasta),
    }),
  );
  return r.ok ? { ok: true, datos: { mensajeId: Number(r.datos) } } : r;
}

export async function abrirConversacionAction(e: {
  clienteId: string | null;
  pedidoId: string | null;
}): Promise<ResultadoPanel<{ id: string }>> {
  await exigirMismoOrigen();
  if (e.clienteId == null && e.pedidoId == null) return fallo("CHAT_NO_EXISTE");
  if ((e.clienteId != null && !esUuid(e.clienteId)) || (e.pedidoId != null && !esUuid(e.pedidoId))) {
    return fallo("PEDIDO_INEXISTENTE");
  }
  const supabase = await createClient();
  const r = resolverRpc<string>(
    await supabase.rpc("abrir_conversacion_panel", {
      p_cliente_id: e.clienteId ?? NULO,
      p_pedido_id: e.pedidoId ?? NULO,
    }),
  );
  return r.ok ? { ok: true, datos: { id: String(r.datos) } } : r;
}

export async function marcarLeidaPanelAction(e: {
  conversacionId: string;
  hastaId: number;
}): Promise<ResultadoPanel<null>> {
  await exigirMismoOrigen();
  if (!esUuid(e.conversacionId)) return fallo("CHAT_NO_EXISTE");
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("marcar_leida_panel", {
      p_conversacion_id: e.conversacionId,
      p_hasta_id: marca(e.hastaId),
    }),
  );
  return r.ok ? { ok: true, datos: null } : r;
}

export async function resolverConversacionAction(conversacionId: string): Promise<ResultadoPanel<null>> {
  await exigirMismoOrigen();
  if (!esUuid(conversacionId)) return fallo("CHAT_NO_EXISTE");
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("resolver_conversacion_panel", { p_conversacion_id: conversacionId }),
  );
  return r.ok ? { ok: true, datos: null } : r;
}

/**
 * Paso 1 de una foto del personal (diseño 8): `autorizar_foto_panel` con la sesión deja la foto autorizada y da
 * su ruta; con ella, el service role firma la subida al depósito `mensajes` (sin políticas de insert). El rol se
 * revisa antes de crear el cliente de service role, como prepararComprobanteReembolsoAction.
 */
export async function prepararFotoPanelAction(e: {
  conversacionId: string;
  mime: string;
  tamano: number;
}): Promise<ResultadoPanel<{ ruta: string; token: string }>> {
  await exigirMismoOrigen();
  if (!esUuid(e.conversacionId)) return fallo("CHAT_NO_EXISTE");
  const tamano =
    typeof e.tamano === "number" && Number.isSafeInteger(e.tamano) && e.tamano >= 1 && e.tamano <= TAMANO_MAXIMO
      ? e.tamano
      : null;
  if (typeof e.mime !== "string" || !esMimeFotoChat(e.mime) || tamano === null) return fallo("CHAT_FOTO_INVALIDA");
  const supabase = await createClient();
  if (!(await esPersonal(supabase))) return fallo("ROL_INSUFICIENTE");
  const servicio = crearClienteAdmin();
  if (!servicio) return fallo("SOLO_SERVIDOR");
  const r = resolverRpc<string>(
    await supabase.rpc("autorizar_foto_panel", {
      p_conversacion_id: e.conversacionId,
      p_mime: e.mime,
      p_tamano: tamano,
    }),
  );
  if (!r.ok) return r;
  const ruta = String(r.datos);
  const { data, error } = await servicio.storage.from("mensajes").createSignedUploadUrl(ruta, { upsert: false });
  if (error || !data) {
    capturarError("chat.panel.foto.firma", error ?? new Error("sin URL firmada"), {
      conversacionId: e.conversacionId,
    });
    return fallo("ERROR_DESCONOCIDO");
  }
  return { ok: true, datos: { ruta, token: data.token } };
}

/**
 * Paso 3 (diseño 8): el service role baja el archivo y revisa tamaño, tipo y firma de los bytes
 * (`revisarFotoSubida`, que borra el que no pasa); si pasa, `registrar_foto_panel` con la sesión la confirma.
 */
export async function confirmarFotoPanelAction(e: {
  conversacionId: string;
  ruta: string;
}): Promise<ResultadoPanel<{ fotoId: string }>> {
  await exigirMismoOrigen();
  if (!esUuid(e.conversacionId)) return fallo("CHAT_NO_EXISTE");
  if (
    typeof e.ruta !== "string" ||
    !RUTA_FOTO.test(e.ruta) ||
    !e.ruta.startsWith(`${e.conversacionId.toLowerCase()}/`)
  ) {
    return fallo("CHAT_FOTO_VENCIDA");
  }
  const supabase = await createClient();
  if (!(await esPersonal(supabase))) return fallo("ROL_INSUFICIENTE");
  const servicio = crearClienteAdmin();
  if (!servicio) return fallo("SOLO_SERVIDOR");
  const revisada = await revisarFotoSubida(servicio as unknown as SupabaseClient, e.ruta);
  if (!revisada.ok) return fallo("CHAT_FOTO_INVALIDA");
  const r = resolverRpc<string>(
    await supabase.rpc("registrar_foto_panel", {
      p_conversacion_id: e.conversacionId,
      p_ruta: e.ruta,
      p_sha256: revisada.sha256,
    }),
  );
  return r.ok ? { ok: true, datos: { fotoId: String(r.datos) } } : r;
}
```

En `saskesita/src/lib/chat/leer.ts`:
- la línea `import type { ChatDeMiPedido, PaginaClienta } from "@/lib/chat/tipos";` pasa a:
  ```ts
  import type {
    Bandeja,
    ChatDeMiPedido,
    ConversacionPanel,
    FiltroBandeja,
    MensajesDePedido,
    PaginaClienta,
  } from "@/lib/chat/tipos";
  ```
- inmediatamente después de esa línea (ya cambiada) va:
  ```ts
  import { UUID } from "@/lib/chat/reglas";
  ```
- después del último `import` del archivo va:
  ```ts
  import { createClient } from "@/lib/supabase/server";
  ```
  Si P3·T3 ya importa `UUID` o `createClient`, no se repiten (P4-2).
- al final del archivo:
  ```ts

  /**
   * La bandeja del panel (diseño 5.3), con la sesión. `pagina` empieza en 1. Sin búsqueda no se manda `p_q`
   * (vale nulo en la base). Un error da `null` y va a Sentry.
   */
  export async function leerBandeja(filtro: FiltroBandeja, q: string | null, pagina: number): Promise<Bandeja | null> {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("bandeja_mensajes_panel", {
      p_filtro: filtro,
      p_pagina: pagina,
      ...(q ? { p_q: q } : {}),
    });
    if (error) {
      capturarError("chat.panel.bandeja_mensajes_panel", error, {});
      return null;
    }
    const d = (data ?? {}) as Partial<Bandeja>;
    return { total: Number(d.total ?? 0), filas: Array.isArray(d.filas) ? d.filas : [] };
  }

  /**
   * La conversación para el primer render de /panel/mensajes/[id] (diseño 5.4), con la sesión. Solo `p_id`: los
   * 50 más nuevos. No marca leído (eso lo hace `Conversacion` ya a la vista). Un id sin forma de uuid y
   * `CHAT_NO_EXISTE` dan `null` sin Sentry; cualquier otro error, `null` con Sentry.
   */
  export async function leerConversacionPanel(id: string): Promise<ConversacionPanel | null> {
    if (!UUID.test(id)) return null;
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("conversacion_panel", { p_id: id });
    if (error) {
      if (codigoDe(error.message) !== "CHAT_NO_EXISTE") capturarError("chat.panel.conversacion_panel", error, {});
      return null;
    }
    return (data ?? null) as ConversacionPanel | null;
  }

  /** «Mensajes de este pedido» (diseño 5.5): los 5 más recientes. Un error da `null` y va a Sentry. */
  export async function mensajesDePedidoPanel(pedidoId: string): Promise<MensajesDePedido | null> {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("mensajes_de_pedido_panel", { p_pedido_id: pedidoId, p_limite: 5 });
    if (error) {
      capturarError("chat.panel.mensajes_de_pedido_panel", error, {});
      return null;
    }
    const d = (data ?? {}) as Partial<MensajesDePedido>;
    return { conversacion_id: d.conversacion_id ?? null, mensajes: Array.isArray(d.mensajes) ? d.mensajes : [] };
  }
  ```

- [ ] **Step 4: Correrla y verla pasar**

Run: `npx vitest run --project contract tests/contract/acciones-chat-panel.test.ts tests/contract/acciones-chat.test.ts`
Expected: PASS, las 18 de `acciones-chat-panel.test.ts` y las de P3·T3 sin cambios.

Run: `npx vitest run --project unit tests/unit/rpc-revocadas.test.ts`
Expected: PASS. Las nueve funciones del personal llevan `grant` a `authenticated` y no están en la lista de revocadas.

Run: `npx tsc --noEmit && npx eslint src/lib/datos/acciones-chat-panel.ts src/lib/chat/leer.ts tests/contract/acciones-chat-panel.test.ts`
Expected: sin errores.

- [ ] **Step 5: Commit**

```bash
git add saskesita/src/lib/datos/acciones-chat-panel.ts saskesita/src/lib/chat/leer.ts saskesita/tests/contract/acciones-chat-panel.test.ts
git commit -m "$(cat <<'MSG'
feat(chat): acciones y lecturas del chat en el panel

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 3: La ruta de foto del panel

**Files:**
- Create: `saskesita/src/app/panel/mensajes/foto/[id]/route.ts`
- Modify (test): `saskesita/tests/contract/chat-foto-ruta.test.ts` (lo crea P3·T4). Anclas:
  - la línea `import { beforeEach, describe, expect, it, vi } from "vitest";`;
  - el final del archivo: un `describe` nuevo (sección 6 del contrato: «Un `describe` por ruta»).

**Interfaces:**
- Consumes: `UUID` (`reglas.ts`); `esPersonal` (`src/lib/datos/resultado-panel.ts:83`); la tabla `mensajes_fotos` con su política `mensajes_fotos_lee_personal` (D12) y el depósito `mensajes` con `mensajes_select_personal` (5.1, P1·T1); la forma de `src/app/panel/comprobantes/[id]/archivo/route.ts:13-44`.
- Produces: `GET /panel/mensajes/foto/[id]` (5.9), que arma `urlFoto` de `canalPanel` (T4).

- [ ] **Step 1: La prueba que falla**

En `saskesita/tests/contract/chat-foto-ruta.test.ts`, la línea `import { beforeEach, describe, expect, it, vi } from "vitest";` pasa a:

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
```

Y al final del archivo:

```ts

/**
 * P4·T3 · La foto para el personal (diseño 7.5 y 8): la sesión y el rol, la ruta leída con la sesión (solo de
 * una foto confirmada) y la firma con la sesión. Sus dobles van aquí, con doMock, para no tocar los de arriba.
 */
describe("GET /panel/mensajes/foto/[id]", () => {
  const FOTO_P = "6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d";
  const CONV_P = "0f1e2d3c-4b5a-4968-8776-655443322110";
  const RUTA_P = `${CONV_P}/${FOTO_P}.webp`;
  const FIRMADA_P = `http://127.0.0.1:54331/storage/v1/object/sign/mensajes/${RUTA_P}?token=p`;
  const p = {
    esPersonal: vi.fn(),
    from: vi.fn(),
    fila: vi.fn(),
    bucket: vi.fn(),
    createSignedUrl: vi.fn(),
    filtros: [] as unknown[][],
  };
  let fotoPanel: typeof import("@/app/panel/mensajes/foto/[id]/route").GET;
  const pedirPanel = (id: string) =>
    fotoPanel(new Request(`http://localhost/panel/mensajes/foto/${id}`), { params: Promise.resolve({ id }) });

  beforeAll(async () => {
    const consulta = {
      select(...a: unknown[]) {
        p.filtros.push(["select", ...a]);
        return consulta;
      },
      eq(...a: unknown[]) {
        p.filtros.push(["eq", ...a]);
        return consulta;
      },
      not(...a: unknown[]) {
        p.filtros.push(["not", ...a]);
        return consulta;
      },
      maybeSingle: () => p.fila(),
    };
    p.from.mockImplementation(() => consulta);
    vi.resetModules();
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: async () => ({ from: p.from, storage: { from: p.bucket } }),
    }));
    vi.doMock("@/lib/datos/resultado-panel", () => ({ esPersonal: p.esPersonal }));
    ({ GET: fotoPanel } = await import("@/app/panel/mensajes/foto/[id]/route"));
  });
  afterAll(() => {
    vi.doUnmock("@/lib/supabase/server");
    vi.doUnmock("@/lib/datos/resultado-panel");
    vi.resetModules();
  });
  beforeEach(() => {
    p.filtros.length = 0;
    p.from.mockClear();
    p.esPersonal.mockReset().mockResolvedValue(true);
    p.fila.mockReset().mockResolvedValue({ data: { ruta: RUTA_P }, error: null });
    p.bucket.mockReset().mockReturnValue({ createSignedUrl: p.createSignedUrl });
    p.createSignedUrl.mockReset().mockResolvedValue({ data: { signedUrl: FIRMADA_P }, error: null });
  });

  it("con el rol: lee con la sesión la ruta de una foto confirmada y responde 302 a la URL firmada por 120 s, sin caché", async () => {
    const r = await pedirPanel(FOTO_P);
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe(FIRMADA_P);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(p.from).toHaveBeenCalledWith("mensajes_fotos");
    expect(p.filtros).toEqual([
      ["select", "ruta"],
      ["eq", "id", FOTO_P],
      ["not", "sha256", "is", null],
    ]);
    expect(p.bucket).toHaveBeenCalledWith("mensajes");
    expect(p.createSignedUrl).toHaveBeenCalledWith(RUTA_P, 120);
  });

  it("un id sin forma de uuid: 404 sin preguntar el rol", async () => {
    const r = await pedirPanel("../x");
    expect(r.status).toBe(404);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(p.esPersonal).not.toHaveBeenCalled();
  });

  it("sin el rol (el almacén, una clienta o nadie): 403 sin leer nada", async () => {
    p.esPersonal.mockResolvedValue(false);
    const r = await pedirPanel(FOTO_P);
    expect(r.status).toBe(403);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(p.from).not.toHaveBeenCalled();
    expect(p.createSignedUrl).not.toHaveBeenCalled();
  });

  it("sin fila (no existe o no se ha confirmado): 404; la lectura falla: 500; la firma falla: 502", async () => {
    p.fila.mockResolvedValue({ data: null, error: null });
    expect((await pedirPanel(FOTO_P)).status).toBe(404);
    p.fila.mockResolvedValue({ data: null, error: { message: "timeout" } });
    expect((await pedirPanel(FOTO_P)).status).toBe(500);
    p.fila.mockResolvedValue({ data: { ruta: RUTA_P }, error: null });
    p.createSignedUrl.mockResolvedValue({ data: null, error: { message: "x" } });
    const r = await pedirPanel(FOTO_P);
    expect(r.status).toBe(502);
    expect(r.headers.get("cache-control")).toBe("no-store");
  });
});
```

- [ ] **Step 2: Correrla y verla fallar**

Run: `npx vitest run --project contract tests/contract/chat-foto-ruta.test.ts`
Expected: FAIL en el `beforeAll` del `describe` nuevo: el `import()` no encuentra `@/app/panel/mensajes/foto/[id]/route` y sus 4 pruebas salen fallidas. Las 10 de P3·T4 siguen en verde.

- [ ] **Step 3: El código mínimo**

Crear `saskesita/src/app/panel/mensajes/foto/[id]/route.ts`:

```ts
import { NextResponse } from "next/server";
import { UUID } from "@/lib/chat/reglas";
import { esPersonal } from "@/lib/datos/resultado-panel";
import { createClient } from "@/lib/supabase/server";

/**
 * Una foto del chat para el personal (diseño 7.5 y 8; contrato 5.9). El HTML nunca lleva una URL firmada:
 * `<img>` apunta aquí. Como el archivo de un comprobante: se revisa la sesión y el rol, se lee la ruta con la
 * sesión (RLS de mensajes_fotos) y se firma con la sesión (política mensajes_select_personal del depósito), por
 * 120 s y con 302 sin caché. Una foto autorizada que todavía no se confirma (sin sha256) no se enseña: nadie ha
 * revisado sus bytes.
 */
const VIGENCIA_S = 120;
const SIN_CACHE = { "Cache-Control": "no-store" };

function vacia(status: number) {
  return new NextResponse(null, { status, headers: SIN_CACHE });
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return vacia(404);

  const supabase = await createClient();
  if (!(await esPersonal(supabase))) return vacia(403);

  const { data, error } = await supabase
    .from("mensajes_fotos")
    .select("ruta")
    .eq("id", id)
    .not("sha256", "is", null)
    .maybeSingle();
  if (error) return vacia(500);
  if (!data?.ruta) return vacia(404);

  const { data: firma } = await supabase.storage.from("mensajes").createSignedUrl(data.ruta, VIGENCIA_S);
  if (!firma?.signedUrl) return vacia(502);

  return NextResponse.redirect(firma.signedUrl, { status: 302, headers: SIN_CACHE });
}
```

- [ ] **Step 4: Correrla y verla pasar**

Run: `npx vitest run --project contract tests/contract/chat-foto-ruta.test.ts`
Expected: PASS, las 10 de P3·T4 y las 4 nuevas.

Run: `npx tsc --noEmit && npx eslint "src/app/panel/mensajes/foto/[id]/route.ts" tests/contract/chat-foto-ruta.test.ts`
Expected: sin errores.

- [ ] **Step 5: Commit**

```bash
git add "saskesita/src/app/panel/mensajes/foto/[id]/route.ts" saskesita/tests/contract/chat-foto-ruta.test.ts
git commit -m "$(cat <<'MSG'
feat(chat): ruta de foto del chat para el personal

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 4: El canal y la vista del panel

**Files:**
- Modify: `saskesita/src/lib/chat/vista.ts` (lo crea P3·T5). Anclas:
  - el `import type { … } from` de `tipos` que ya tiene el archivo (suma `ConversacionPanel`, P4-2);
  - el final del archivo.
- Modify: `saskesita/src/lib/chat/canal.ts` (lo crea P3·T5). Anclas (sección 6 del contrato):
  - `export type ClaveCanal = { lado: "clienta"; numero: string | null };`;
  - `  return canalClienta(clave.numero);`;
  - el `import` de `vista` que ya tiene el archivo (suma `vistaDePanel`, P4-2);
  - el final del archivo.
- Modify (test): `saskesita/tests/unit/chat-vista.test.ts` (lo crea P3·T5). Anclas: el `import` de `vitest` (suma los nombres que falten de `afterAll`, `beforeAll`, `beforeEach`, `describe`, `expect`, `it` y `vi`), el `}));` que cierra `vi.mock("@/lib/datos/acciones-chat", () => ({` y el final del archivo.
- Modify (test): `saskesita/tests/unit/mi-pedido-vista.test.ts`, `saskesita/tests/unit/mi-pedido-chat.test.ts`, `saskesita/tests/unit/cuenta-mensajes.test.ts` y `saskesita/tests/unit/whatsapp-mi-pedido.test.ts` (P3·T6 a P3·T9). Ancla, en cada uno: el `}));` que cierra `vi.mock("@/lib/datos/acciones-chat", () => ({`.

No se toca ningún componente (D18).

**Por qué cambian cinco pruebas de P3.** Con esta tarea `canal.ts` importa `acciones-chat-panel.ts`, que trae `server-only` por `resultado-panel.ts`, `@/lib/supabase/server` y `@/lib/supabase/admin`. El paquete `server-only` no está instalado (por eso 59 pruebas lo mockean) y Vitest no lo resuelve. Las cinco pruebas de P3 que cargan `canal.ts` (directo, o por `Conversacion` → `VistaMiPedido` o la página de «Mi cuenta → Mensajes») mockean `@/lib/datos/acciones-chat` pero no las acciones del panel: sin el doble de abajo, las cinco truenan al cargar. Es la regla 1 de «Si algo se rompe» y la única excepción a P4-2: el doble va con `vi.mock` arriba del archivo porque el `import` estático de P3 ya carga `canal.ts`; no cambia ningún mock de P3.

**Interfaces:**
- Consumes: `MensajeVista`, `PaginaVista`, `ClaveCanal`, `RespuestaCanal`, `CanalChat`, `canalClienta` y `canalDe` (5.9, P3·T5); `ConversacionPanel` (5.8); las acciones de T2; `mensajeDeError` (`src/lib/errores/codigos.ts:253`).
- Produces: `vistaDePanel`, `canalPanel` y la rama `"panel"` de `canalDe` (5.9).

- [ ] **Step 1: La prueba que falla**

Primero, el doble de las acciones del panel en las cinco pruebas de P3 que cargan `canal.ts`: `chat-vista.test.ts`, `mi-pedido-vista.test.ts`, `mi-pedido-chat.test.ts`, `cuenta-mensajes.test.ts` y `whatsapp-mi-pedido.test.ts`. En cada una, inmediatamente después del `}));` que cierra `vi.mock("@/lib/datos/acciones-chat", () => ({`:

```ts
// P4·T4: canal.ts también importa las acciones del panel, que traen server-only (no instalado en Vitest).
vi.mock("@/lib/datos/acciones-chat-panel", () => ({
  leerConversacionPanelAction: vi.fn(),
  enviarMensajePanelAction: vi.fn(),
  marcarLeidaPanelAction: vi.fn(),
  prepararFotoPanelAction: vi.fn(),
  confirmarFotoPanelAction: vi.fn(),
}));
```

Son las cinco acciones que importa `canal.ts` (Step 3). En `chat-vista.test.ts`, el `vi.doMock` del `describe` nuevo la reemplaza dentro de su `beforeAll`.

Run: `npx vitest run --project unit tests/unit/mi-pedido-vista.test.ts tests/unit/mi-pedido-chat.test.ts tests/unit/cuenta-mensajes.test.ts tests/unit/whatsapp-mi-pedido.test.ts`
Expected: PASS, igual que antes (el doble todavía no se usa).

Después, al final de `saskesita/tests/unit/chat-vista.test.ts`:

```ts

/**
 * P4·T4 · El panel (diseño 5.4; contrato 5.9, D18 y D19): vistaDePanel, canalPanel y la rama "panel" de
 * canalDe. Las acciones son dobles (doMock): las del panel y las de la clienta, que canal.ts también importa.
 */
describe("el panel: vistaDePanel, canalPanel y canalDe (P4·T4)", () => {
  const CONV = "11111111-1111-4111-8111-111111111111";
  const PEDIDO = "33333333-3333-4333-8333-333333333333";
  const F1 = "55555555-5555-4555-8555-555555555555";
  const F2 = "66666666-6666-4666-8666-666666666666";
  const a = {
    leer: vi.fn(),
    enviar: vi.fn(),
    abrir: vi.fn(),
    marcar: vi.fn(),
    resolver: vi.fn(),
    preparar: vi.fn(),
    confirmar: vi.fn(),
  };
  let vista: typeof import("@/lib/chat/vista");
  let canal: typeof import("@/lib/chat/canal");

  const conversacion = (clienta: Partial<ConversacionPanel["clienta"]> = {}): ConversacionPanel => ({
    conversacion: {
      id: CONV,
      estado: "abierta",
      resuelta_en: null,
      resuelta_por_nombre: null,
      creada_en: "2026-12-24T16:00:00Z",
      ultimo_mensaje_en: "2026-12-24T16:20:00Z",
      ultimo_autor: "tienda",
      esperando_desde: null,
      sin_leer: false,
      tienda_leyo_hasta: 1,
      fotos_usadas: 2,
    },
    clienta: { nombre: "Ana López", email: "ana@saskesita.test", telefono: null, cliente_id: null, invitada: false, ...clienta },
    pedidos: [{ id: PEDIDO, numero: "SK-01023", estado: "pagado", creado_en: "2026-12-20T16:00:00Z" }],
    mensajes: [
      {
        id: 1,
        autor: "clienta",
        personal_nombre: null,
        texto: "Hola, ¿ya salió mi pedido?",
        creado_en: "2026-12-24T16:05:00Z",
        pedido_id: PEDIDO,
        pedido_numero: "SK-01023",
        fotos: [F1],
      },
      {
        id: 2,
        autor: "tienda",
        personal_nombre: "Luz",
        texto: "Sí, hoy sale.",
        creado_en: "2026-12-24T16:10:00Z",
        pedido_id: null,
        pedido_numero: null,
        fotos: [],
      },
      {
        id: 3,
        autor: "tienda",
        personal_nombre: null,
        texto: "",
        creado_en: "2026-12-24T16:20:00Z",
        pedido_id: null,
        pedido_numero: null,
        fotos: [F2],
      },
    ],
    hay_anteriores: true,
  });

  beforeAll(async () => {
    vi.resetModules();
    vi.doMock("@/lib/datos/acciones-chat-panel", () => ({
      leerConversacionPanelAction: a.leer,
      enviarMensajePanelAction: a.enviar,
      abrirConversacionAction: a.abrir,
      marcarLeidaPanelAction: a.marcar,
      resolverConversacionAction: a.resolver,
      prepararFotoPanelAction: a.preparar,
      confirmarFotoPanelAction: a.confirmar,
    }));
    vi.doMock("@/lib/datos/acciones-chat", () => ({
      leerMensajesAction: vi.fn(),
      enviarMensajeAction: vi.fn(),
      prepararFotoAction: vi.fn(),
      confirmarFotoAction: vi.fn(),
      marcarLeidaAction: vi.fn(),
    }));
    vista = await import("@/lib/chat/vista");
    canal = await import("@/lib/chat/canal");
  });
  afterAll(() => {
    vi.doUnmock("@/lib/datos/acciones-chat-panel");
    vi.doUnmock("@/lib/datos/acciones-chat");
    vi.resetModules();
  });
  beforeEach(() => {
    for (const f of Object.values(a)) f.mockReset();
  });

  it("vistaDePanel: lo de la tienda es «mío», firma «Saskesita · contestó Luz» y el pedido enlaza al panel", () => {
    expect(vista.vistaDePanel(conversacion())).toEqual({
      conversacionId: CONV,
      mensajes: [
        {
          id: 1,
          mio: false,
          firma: "Ana López",
          texto: "Hola, ¿ya salió mi pedido?",
          creadoEn: "2026-12-24T16:05:00Z",
          pedido: { numero: "SK-01023", href: `/panel/pedidos/${PEDIDO}` },
          fotos: [F1],
        },
        {
          id: 2,
          mio: true,
          firma: "Saskesita · contestó Luz",
          texto: "Sí, hoy sale.",
          creadoEn: "2026-12-24T16:10:00Z",
          pedido: null,
          fotos: [],
        },
        {
          id: 3,
          mio: true,
          firma: "Saskesita",
          texto: "",
          creadoEn: "2026-12-24T16:20:00Z",
          pedido: null,
          fotos: [F2],
        },
      ],
      hayAnteriores: true,
      fotosUsadas: 2,
    });
  });

  it("vistaDePanel: sin nombre, la clienta firma «Invitada» o «Clienta»", () => {
    const firma = (c: ConversacionPanel) => vista.vistaDePanel(c).mensajes[0].firma;
    expect(firma(conversacion({ nombre: null, invitada: true }))).toBe("Invitada");
    expect(firma(conversacion({ nombre: null, invitada: false }))).toBe("Clienta");
  });

  it("canalPanel: cada método llama su acción con la conversación, y leer convierte con vistaDePanel", async () => {
    const c = canal.canalPanel(CONV);
    a.leer.mockResolvedValue({ ok: true, datos: conversacion() });
    expect(await c.leer({ desdeId: 5 })).toEqual({ ok: true, datos: vista.vistaDePanel(conversacion()) });
    expect(a.leer).toHaveBeenCalledWith({ id: CONV, desdeId: 5, antesId: undefined });

    a.enviar.mockResolvedValue({ ok: true, datos: { mensajeId: 9 } });
    expect(await c.enviar({ pedido: PEDIDO, texto: "Hola", fotos: [F1], vistoHasta: 3 })).toEqual({
      ok: true,
      datos: { mensajeId: 9 },
    });
    expect(a.enviar).toHaveBeenCalledWith({
      conversacionId: CONV,
      pedidoId: PEDIDO,
      texto: "Hola",
      fotos: [F1],
      vistoHasta: 3,
    });

    a.preparar.mockResolvedValue({ ok: true, datos: { ruta: `${CONV}/${F1}.jpg`, token: "t" } });
    await c.prepararFoto({ mime: "image/jpeg", tamano: 100 });
    expect(a.preparar).toHaveBeenCalledWith({ conversacionId: CONV, mime: "image/jpeg", tamano: 100 });

    a.confirmar.mockResolvedValue({ ok: true, datos: { fotoId: F1 } });
    expect(await c.confirmarFoto(`${CONV}/${F1}.jpg`)).toEqual({ ok: true, datos: { fotoId: F1 } });
    expect(a.confirmar).toHaveBeenCalledWith({ conversacionId: CONV, ruta: `${CONV}/${F1}.jpg` });

    expect(c.urlFoto(F1)).toBe(`/panel/mensajes/foto/${F1}`);
  });

  it("canalPanel: un error de la acción llega tal cual; una acción que rechaza llega como ERROR_DESCONOCIDO", async () => {
    const c = canal.canalPanel(CONV);
    a.leer.mockResolvedValue({ ok: false, codigo: "CHAT_NO_EXISTE", error: "Esa conversación ya no existe. Recarga la página." });
    expect(await c.leer({})).toEqual({
      ok: false,
      codigo: "CHAT_NO_EXISTE",
      error: "Esa conversación ya no existe. Recarga la página.",
    });
    a.enviar.mockRejectedValue(new Error("red caída"));
    expect(await c.enviar({ pedido: null, texto: "Hola", fotos: [], vistoHasta: 0 })).toEqual({
      ok: false,
      codigo: "ERROR_DESCONOCIDO",
      error: mensajeDeError(null),
    });
  });

  it("canalPanel: marcarLeida nunca falla a la vista", async () => {
    const c = canal.canalPanel(CONV);
    a.marcar.mockResolvedValue({ ok: true, datos: null });
    await expect(c.marcarLeida(7)).resolves.toBeUndefined();
    expect(a.marcar).toHaveBeenCalledWith({ conversacionId: CONV, hastaId: 7 });
    a.marcar.mockResolvedValue({ ok: false, codigo: "ROL_INSUFICIENTE", error: "x" });
    await expect(c.marcarLeida(8)).resolves.toBeUndefined();
    a.marcar.mockRejectedValue(new Error("red caída"));
    await expect(c.marcarLeida(9)).resolves.toBeUndefined();
  });

  it("canalPanel: una marca de leído que falla se reintenta tras la siguiente lectura buena, con la mayor", async () => {
    const c = canal.canalPanel(CONV);
    const tanda = () => new Promise((r) => setTimeout(r, 0));
    a.marcar
      .mockRejectedValueOnce(new Error("red caída"))
      .mockResolvedValueOnce({ ok: false, codigo: "ROL_INSUFICIENTE", error: "x" });
    await c.marcarLeida(3);
    await c.marcarLeida(5);
    // Una lectura que falla no reintenta.
    a.leer.mockResolvedValueOnce({ ok: false, codigo: "ERROR_DESCONOCIDO", error: "x" });
    await c.leer({});
    await tanda();
    expect(a.marcar).toHaveBeenCalledTimes(2);
    // La siguiente buena reintenta con la mayor; con ok se limpia, y la que sigue ya no marca.
    a.leer.mockResolvedValue({ ok: true, datos: conversacion() });
    a.marcar.mockResolvedValue({ ok: true, datos: null });
    await c.leer({});
    await tanda();
    expect(a.marcar).toHaveBeenCalledTimes(3);
    expect(a.marcar).toHaveBeenLastCalledWith({ conversacionId: CONV, hastaId: 5 });
    await c.leer({});
    await tanda();
    expect(a.marcar).toHaveBeenCalledTimes(3);
  });

  it("canalDe: la clave del panel usa las acciones del panel; la de la clienta sigue igual", async () => {
    a.leer.mockResolvedValue({ ok: true, datos: conversacion() });
    await canal.canalDe({ lado: "panel", conversacionId: CONV }).leer({});
    expect(a.leer).toHaveBeenCalledWith({ id: CONV, desdeId: undefined, antesId: undefined });
    expect(canal.canalDe({ lado: "panel", conversacionId: CONV }).urlFoto(F2)).toBe(`/panel/mensajes/foto/${F2}`);
    expect(canal.canalDe({ lado: "clienta", numero: null }).urlFoto(F2)).toBe(`/cuenta/mensajes/foto/${F2}`);
  });
});
```

En los `import` del archivo (P4-2): `import type { ConversacionPanel } from "@/lib/chat/tipos";` y `import { mensajeDeError } from "@/lib/errores/codigos";`.

- [ ] **Step 2: Correrla y verla fallar**

Run: `npx vitest run --project unit tests/unit/chat-vista.test.ts`
Expected: FAIL en las 7 nuevas: `vista.vistaDePanel is not a function` y `canal.canalPanel is not a function`. Las de P3·T5 siguen en verde. (`tsc` también fallaría: `canalPanel` y `vistaDePanel` no existen y `{ lado: "panel" }` no es un `ClaveCanal`.)

- [ ] **Step 3: El código mínimo**

En `saskesita/src/lib/chat/vista.ts`, sumar `ConversacionPanel` al `import type` de `tipos` que ya tiene, y al final del archivo:

```ts

/**
 * La conversación del panel (diseño 5.4; contrato 5.9). `mio` es lo de la tienda. La tienda firma «Saskesita ·
 * contestó Luz» (o «Saskesita» si no hay nombre); la clienta, con su nombre, o «Invitada» o «Clienta». La
 * etiqueta «Sobre el pedido …» enlaza al detalle del pedido en el panel. El nombre de quien contestó solo se ve
 * aquí: la clienta siempre ve «Saskesita» (vistaDeClienta).
 */
export function vistaDePanel(c: ConversacionPanel): PaginaVista {
  const clienta = c.clienta.nombre ?? (c.clienta.invitada ? "Invitada" : "Clienta");
  return {
    conversacionId: c.conversacion.id,
    mensajes: c.mensajes.map((m) => ({
      id: m.id,
      mio: m.autor === "tienda",
      firma:
        m.autor === "tienda"
          ? m.personal_nombre
            ? `Saskesita · contestó ${m.personal_nombre}`
            : "Saskesita"
          : clienta,
      texto: m.texto,
      creadoEn: m.creado_en,
      pedido: m.pedido_numero
        ? { numero: m.pedido_numero, href: m.pedido_id ? `/panel/pedidos/${m.pedido_id}` : null }
        : null,
      fotos: m.fotos,
    })),
    hayAnteriores: c.hay_anteriores,
    fotosUsadas: c.conversacion.fotos_usadas,
  };
}
```

En `saskesita/src/lib/chat/canal.ts`:
- `export type ClaveCanal = { lado: "clienta"; numero: string | null };` pasa a:
  ```ts
  export type ClaveCanal = { lado: "clienta"; numero: string | null } | { lado: "panel"; conversacionId: string };
  ```
- `  return canalClienta(clave.numero);` pasa a:
  ```ts
    return clave.lado === "panel" ? canalPanel(clave.conversacionId) : canalClienta(clave.numero);
  ```
- se suma `vistaDePanel` al `import` de `vista` que ya tiene el archivo, y estas dos líneas a los `import` (P4-2):
  ```ts
  import {
    confirmarFotoPanelAction,
    enviarMensajePanelAction,
    leerConversacionPanelAction,
    marcarLeidaPanelAction,
    prepararFotoPanelAction,
  } from "@/lib/datos/acciones-chat-panel";
  import { mensajeDeError } from "@/lib/errores/codigos";
  ```
- al final del archivo:
  ```ts

  /** Una acción del panel que rechaza (red caída u origen ajeno) llega a la vista como un error más. */
  async function seguroPanel<T>(accion: Promise<RespuestaCanal<T>>): Promise<RespuestaCanal<T>> {
    try {
      return await accion;
    } catch {
      return { ok: false, codigo: "ERROR_DESCONOCIDO", error: mensajeDeError(null) };
    }
  }

  /**
   * El canal del panel (P4·T4; contrato 5.9): las acciones de acciones-chat-panel.ts con la sesión del personal.
   * `leer` convierte con vistaDePanel; `pedido` es el id del pedido marcado; las fotos se ven por la ruta del
   * panel, que firma con la sesión.
   */
  export function canalPanel(conversacionId: string): CanalChat {
    // La marca más alta que falló (0, ninguna). Como en canalClienta, la reintenta la siguiente lectura buena:
    // si se queda sin marcar, sale el correo «Tienes un mensaje nuevo» a la tienda aunque ya lo leyeron (diseño 9).
    let pendiente = 0;
    async function marcar(hastaId: number) {
      // Nunca falla a la vista: seguroPanel vuelve un rechazo un error más.
      const r = await seguroPanel(marcarLeidaPanelAction({ conversacionId, hastaId }));
      if (!r.ok) pendiente = Math.max(pendiente, hastaId);
      else if (hastaId >= pendiente) pendiente = 0;
    }
    return {
      async leer(e) {
        const r = await seguroPanel(
          leerConversacionPanelAction({ id: conversacionId, desdeId: e.desdeId, antesId: e.antesId }),
        );
        if (r.ok && pendiente > 0) void marcar(pendiente);
        return r.ok ? { ok: true, datos: vistaDePanel(r.datos) } : r;
      },
      enviar: (e) =>
        seguroPanel(
          enviarMensajePanelAction({
            conversacionId,
            pedidoId: e.pedido,
            texto: e.texto,
            fotos: e.fotos,
            vistoHasta: e.vistoHasta,
          }),
        ),
      prepararFoto: (e) => seguroPanel(prepararFotoPanelAction({ conversacionId, mime: e.mime, tamano: e.tamano })),
      confirmarFoto: (ruta) => seguroPanel(confirmarFotoPanelAction({ conversacionId, ruta })),
      marcarLeida: marcar,
      urlFoto: (fotoId) => `/panel/mensajes/foto/${fotoId}`,
    };
  }
  ```

- [ ] **Step 4: Correrla y verla pasar**

Run: `npx vitest run --project unit tests/unit/chat-vista.test.ts tests/unit/chat-burbuja.test.ts tests/unit/mi-pedido-vista.test.ts tests/unit/mi-pedido-chat.test.ts tests/unit/cuenta-mensajes.test.ts tests/unit/whatsapp-mi-pedido.test.ts`
Expected: PASS, las de P3 y las 7 nuevas. Si alguna de P3 truena al cargar con `server-only` (o `Failed to resolve import`), le falta el doble del Step 1.

Run: `npx tsc --noEmit && npx eslint src/lib/chat/vista.ts src/lib/chat/canal.ts tests/unit/chat-vista.test.ts tests/unit/mi-pedido-vista.test.ts tests/unit/mi-pedido-chat.test.ts tests/unit/cuenta-mensajes.test.ts tests/unit/whatsapp-mi-pedido.test.ts`
Expected: sin errores. Si `tsc` señala un `switch` o un `if` de `Conversacion` sobre `clave.numero` que ya no compila con la unión nueva, la tarea se detiene y lo reporta (D18: los componentes no se tocan; contrato, «Si algo se rompe», 2).

- [ ] **Step 5: Commit**

```bash
git add saskesita/src/lib/chat/vista.ts saskesita/src/lib/chat/canal.ts saskesita/tests/unit/chat-vista.test.ts saskesita/tests/unit/mi-pedido-vista.test.ts saskesita/tests/unit/mi-pedido-chat.test.ts saskesita/tests/unit/cuenta-mensajes.test.ts saskesita/tests/unit/whatsapp-mi-pedido.test.ts
git commit -m "$(cat <<'MSG'
feat(chat): canal y vista del panel para Conversacion

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 5: La bandeja

**Files:**
- Create: `saskesita/src/lib/chat/bandeja.ts`
- Create: `saskesita/src/app/panel/mensajes/page.tsx`
- Create: `saskesita/tests/unit/chat-bandeja.test.ts` (D22; T6 suma un `describe` al final)

**Interfaces:**
- Consumes: `leerBandeja` (T2); `FilaBandeja` y `FiltroBandeja` (5.8); `antiguedad` (`src/lib/hoy/tareas.ts:275`); `fechaHoraPanel` (`src/lib/comprobantes/revision.ts:135`); `limpiarBusqueda` (`src/lib/panel/busqueda.ts:11`); `requiereRol` (`src/lib/auth/roles.ts:64`); `Paginacion` (`src/components/ui/Paginacion.tsx`, 0-indexada) y `EncabezadoPanel` (`src/app/panel/_componentes/etiquetas.tsx:121`).
- Produces: `bandeja.ts` (la sección «Lo que esta parte agrega» de arriba, menos `textoResuelta`) y la página `/panel/mensajes` (diseño 5.3).

Detalles que el diseño no fija y esta tarea decide:
- **Pestañas:** van en el orden del diseño: «Sin contestar», «Todas» y «Resueltas». La activa lleva `aria-current="page"`. Cada una conserva la búsqueda.
- **Buscador:** es un formulario GET con `role="search"`, dentro de `#contenido`, como los de las demás pantallas del panel. Lleva la etiqueta (`sr-only`) «Buscar por nombre, correo o número de pedido» y conserva el filtro.
- **Textos de la bandeja vacía:** con búsqueda, «Ninguna conversación coincide con tu búsqueda.»; en «Resueltas», «No hay conversaciones resueltas.». El diseño solo da los otros dos.
- **Lectura caída:** «No se pudieron leer los mensajes. Recarga la página.», con `role="alert"`. Es un texto del panel.
- **El renglón entero es un enlace** a `/panel/mensajes/<id>`, con `prefetch={false}`. Con mensajes sin leer va en negritas y lleva « · sin leer» en `sr-only`, para que no dependa solo del grueso de la letra. El ícono de imagen es el emoji 🖼️ con `aria-hidden` (`Icono` no tiene uno de imagen).
- **Sin `metadata`:** el título queda «Panel · Saskesita», como `/panel/pedidos` (`axeDePagina` lo espera así en T10).

- [ ] **Step 1: La prueba que falla**

Crear `saskesita/tests/unit/chat-bandeja.test.ts`:

```ts
/**
 * Chat · La bandeja del panel (diseño 5.3; contrato 5.9, «Del panel», y D22): bandeja.ts, que es puro, y la
 * página /panel/mensajes. La página se revisa como árbol: sin renderer, los componentes hijos no corren
 * (`buscar` y `texto` del arnés). La sesión, la lectura, Link y Paginacion son dobles.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FilaBandeja } from "@/lib/chat/tipos";
import { fechaHoraPanel } from "@/lib/comprobantes/revision";
import { buscar, texto } from "./_arnes-react";

const m = vi.hoisted(() => ({
  requiereRol: vi.fn(),
  leerBandeja: vi.fn(),
  Paginacion: vi.fn((_p: unknown) => null),
  Link: vi.fn((_p: unknown) => null),
}));
vi.mock("@/lib/auth/roles", () => ({ requiereRol: m.requiereRol }));
vi.mock("@/lib/chat/leer", () => ({ leerBandeja: m.leerBandeja }));
vi.mock("@/components/ui/Paginacion", () => ({ default: m.Paginacion }));
vi.mock("next/link", () => ({ default: m.Link }));

import PaginaMensajes from "@/app/panel/mensajes/page";
import {
  cuandoFila,
  FILTROS_BANDEJA,
  filtroDe,
  hrefBandeja,
  nombreFila,
  POR_PAGINA_BANDEJA,
  textoFotos,
  textoUltimo,
  textoVacio,
} from "@/lib/chat/bandeja";

type Nodo = { type?: unknown; props?: Record<string, unknown> };
const AHORA = Date.parse("2026-12-24T18:00:00Z");
const hace = (horas: number) => new Date(AHORA - horas * 3_600_000).toISOString();
const fila = (extra: Partial<FilaBandeja> = {}): FilaBandeja => ({
  id: "c1",
  nombre: "Ana López",
  invitada: false,
  pedido_numero: "SK-01023",
  extracto: "Hola, ¿ya salió mi pedido?",
  fotos: 0,
  ultimo_autor: "clienta",
  ultimo_mensaje_en: hace(3),
  esperando_desde: hace(3),
  sin_leer: true,
  estado: "abierta",
  ...extra,
});
const pagina = (sp: Record<string, string | undefined> = {}) =>
  PaginaMensajes({ searchParams: Promise.resolve(sp) }) as Promise<unknown>;
const enlaces = (arbol: unknown) => buscar(arbol, (n) => n.type === m.Link);
const enlace = (arbol: unknown, href: string) => enlaces(arbol).find((n) => n.props?.href === href) as Nodo;

beforeEach(() => {
  vi.clearAllMocks();
  m.requiereRol.mockResolvedValue({ activo: true, rol: "auxiliar", nombre: "Luz" });
  m.leerBandeja.mockResolvedValue({ total: 0, filas: [] });
});

describe("bandeja.ts (P4·T5)", () => {
  it("los filtros: tres pestañas en orden, 25 por página y cualquier otro valor es «todas»", () => {
    expect(FILTROS_BANDEJA.map((f) => f.etiqueta)).toEqual(["Sin contestar", "Todas", "Resueltas"]);
    expect(POR_PAGINA_BANDEJA).toBe(25);
    expect(filtroDe("sin_contestar")).toBe("sin_contestar");
    expect(filtroDe("resueltas")).toBe("resueltas");
    for (const v of ["todas", undefined, "otra", ["resueltas"], 3]) expect(filtroDe(v)).toBe("todas");
  });

  it("hrefBandeja: el filtro solo si no es «todas» y la búsqueda si trae algo", () => {
    expect(hrefBandeja("todas", null)).toBe("/panel/mensajes");
    expect(hrefBandeja("sin_contestar", null)).toBe("/panel/mensajes?filtro=sin_contestar");
    expect(hrefBandeja("resueltas", "SK-01023")).toBe("/panel/mensajes?filtro=resueltas&q=SK-01023");
    expect(hrefBandeja("todas", "ana lópez")).toBe("/panel/mensajes?q=ana+l%C3%B3pez");
  });

  it("nombreFila: la cuenta con su nombre; la invitada con la marca; sin nombre, «Clienta» o «Invitada»", () => {
    expect(nombreFila(fila())).toBe("Ana López");
    expect(nombreFila(fila({ nombre: null }))).toBe("Clienta");
    expect(nombreFila(fila({ nombre: "Ana", invitada: true }))).toBe("Ana · invitada");
    expect(nombreFila(fila({ nombre: null, invitada: true }))).toBe("Invitada");
  });

  it("textoUltimo y textoFotos: el principio del mensaje; si es solo de fotos, «Foto» o «N fotos»", () => {
    expect(textoUltimo(fila())).toEqual({ texto: "Hola, ¿ya salió mi pedido?", soloFotos: false });
    expect(textoUltimo(fila({ extracto: "", fotos: 1 }))).toEqual({ texto: "Foto", soloFotos: true });
    expect(textoUltimo(fila({ extracto: "", fotos: 3 }))).toEqual({ texto: "3 fotos", soloFotos: true });
    expect(textoUltimo(fila({ extracto: "Mira", fotos: 2 }))).toEqual({ texto: "Mira", soloFotos: false });
    expect(textoFotos(1)).toBe("Foto");
    expect(textoFotos(2)).toBe("2 fotos");
  });

  it("cuandoFila: «espera hace 3 h» si está sin contestar; si no, la hora del último mensaje", () => {
    expect(cuandoFila(fila(), AHORA)).toBe("espera hace 3 h");
    expect(cuandoFila(fila({ esperando_desde: hace(0.5) }), AHORA)).toBe("espera hace 30 min");
    expect(cuandoFila(fila({ esperando_desde: null, ultimo_mensaje_en: hace(30) }), AHORA)).toBe(fechaHoraPanel(hace(30)));
  });

  it("textoVacio: los dos del diseño, el de «Resueltas» y el de una búsqueda sin resultados", () => {
    expect(textoVacio("sin_contestar", null)).toBe("No hay mensajes sin contestar.");
    expect(textoVacio("todas", null)).toBe("Todavía no hay mensajes.");
    expect(textoVacio("resueltas", null)).toBe("No hay conversaciones resueltas.");
    expect(textoVacio("todas", "ana")).toBe("Ninguna conversación coincide con tu búsqueda.");
  });
});

describe("la página /panel/mensajes (P4·T5)", () => {
  it("es de la administradora y la auxiliar, y lee con el filtro, la búsqueda limpia y la página de la base", async () => {
    await pagina({ filtro: "sin_contestar", q: "  ana  ", pagina: "2" });
    expect(m.requiereRol).toHaveBeenCalledWith(["administradora", "auxiliar"]);
    expect(m.leerBandeja).toHaveBeenLastCalledWith("sin_contestar", "ana", 3);
    await pagina();
    expect(m.leerBandeja).toHaveBeenLastCalledWith("todas", null, 1);
    await pagina({ filtro: "otra", q: "   ", pagina: "-4" });
    expect(m.leerBandeja).toHaveBeenLastCalledWith("todas", null, 1);
  });

  it("las pestañas: en orden, la activa con aria-current y cada una conserva la búsqueda", async () => {
    const arbol = await pagina({ filtro: "resueltas", q: "ana" });
    const tabs = enlaces(arbol).filter((n) => ["Sin contestar", "Todas", "Resueltas"].includes(texto(n)));
    expect(tabs.map((n) => [texto(n), n.props?.href, n.props?.["aria-current"]])).toEqual([
      ["Sin contestar", "/panel/mensajes?filtro=sin_contestar&q=ana", undefined],
      ["Todas", "/panel/mensajes?q=ana", undefined],
      ["Resueltas", "/panel/mensajes?filtro=resueltas&q=ana", "page"],
    ]);
  });

  it("el buscador: formulario GET con role=search, su etiqueta, el campo q y el filtro escondido", async () => {
    const arbol = await pagina({ filtro: "sin_contestar", q: "ana" });
    const [form] = buscar(arbol, (n) => n.type === "form") as Nodo[];
    expect(form.props).toMatchObject({ role: "search", method: "get", action: "/panel/mensajes" });
    const campos = buscar(form, (n) => n.type === "input") as Nodo[];
    expect(campos.map((c) => c.props)).toEqual([
      expect.objectContaining({ type: "hidden", name: "filtro", value: "sin_contestar" }),
      expect.objectContaining({ id: "buscar-mensajes", type: "search", name: "q", defaultValue: "ana" }),
    ]);
    const [etiqueta] = buscar(form, (n) => n.type === "label") as Nodo[];
    expect(etiqueta.props?.htmlFor).toBe("buscar-mensajes");
    expect(texto(etiqueta)).toBe("Buscar por nombre, correo o número de pedido");
    // Sin filtro, sin el campo escondido.
    const sinFiltro = await pagina();
    expect(buscar(sinFiltro, (n) => n.type === "input" && n.props?.type === "hidden")).toEqual([]);
  });

  it("cada renglón enlaza entero a su conversación, con nombre, pedido, cuándo y el último mensaje", async () => {
    m.leerBandeja.mockResolvedValue({
      total: 2,
      filas: [
        fila(),
        fila({
          id: "c2",
          nombre: null,
          invitada: true,
          pedido_numero: "SK-01030",
          extracto: "",
          fotos: 2,
          ultimo_autor: "tienda",
          ultimo_mensaje_en: hace(30),
          esperando_desde: null,
          sin_leer: false,
        }),
      ],
    });
    const arbol = await pagina();
    const uno = enlace(arbol, "/panel/mensajes/c1");
    expect(uno.props?.prefetch).toBe(false);
    expect(String(uno.props?.className)).toContain("font-semibold");
    for (const t of ["Ana López", "SK-01023", "espera hace", "Hola, ¿ya salió mi pedido?", " · sin leer"]) {
      expect(texto(uno), t).toContain(t);
    }
    const dos = enlace(arbol, "/panel/mensajes/c2");
    expect(String(dos.props?.className)).not.toContain("font-semibold");
    for (const t of ["Invitada", "SK-01030", fechaHoraPanel(hace(30)), "2 fotos"]) expect(texto(dos), t).toContain(t);
    expect(texto(dos)).not.toContain("sin leer");
    expect(buscar(dos, (n) => n.props?.["aria-hidden"] === "true")).toHaveLength(1);
    expect(buscar(uno, (n) => n.props?.["aria-hidden"] === "true")).toHaveLength(0);
  });

  it("vacía dice por qué; con la lectura caída avisa con role=alert y sin paginación", async () => {
    expect(texto(await pagina({ filtro: "sin_contestar" }))).toContain("No hay mensajes sin contestar.");
    expect(texto(await pagina())).toContain("Todavía no hay mensajes.");
    m.leerBandeja.mockResolvedValue(null);
    const arbol = await pagina();
    const [alerta] = buscar(arbol, (n) => n.props?.role === "alert") as Nodo[];
    expect(texto(alerta)).toBe("No se pudieron leer los mensajes. Recarga la página.");
    expect(buscar(arbol, (n) => n.type === m.Paginacion)).toEqual([]);
  });

  it("la paginación: 25 por página, la página de la dirección y los filtros que conserva", async () => {
    m.leerBandeja.mockResolvedValue({ total: 60, filas: [fila()] });
    const arbol = await pagina({ filtro: "resueltas", q: "ana", pagina: "2" });
    const [p] = buscar(arbol, (n) => n.type === m.Paginacion) as Nodo[];
    expect(p.props).toEqual({
      pagina: 2,
      total: 60,
      porPagina: 25,
      basePath: "/panel/mensajes",
      parametros: { filtro: "resueltas", q: "ana" },
    });
  });
});
```

- [ ] **Step 2: Correrla y verla fallar**

Run: `npx vitest run --project unit tests/unit/chat-bandeja.test.ts`
Expected: FAIL al cargar, con `Failed to resolve import "@/app/panel/mensajes/page"`.

- [ ] **Step 3: El código mínimo**

Crear `saskesita/src/lib/chat/bandeja.ts`:

```ts
import { fechaHoraPanel } from "@/lib/comprobantes/revision";
import { antiguedad } from "@/lib/hoy/tareas";
import type { FilaBandeja, FiltroBandeja } from "./tipos";

/**
 * La bandeja de /panel/mensajes (diseño 5.3; contrato 5.9, «Del panel»): lo que no es componente. Puro: lo
 * usan la página y sus pruebas.
 */

/** Como /panel/pedidos. */
export const POR_PAGINA_BANDEJA = 25;

/** Las pestañas, en el orden del diseño. «Todas» es la de por omisión. */
export const FILTROS_BANDEJA: { filtro: FiltroBandeja; etiqueta: string }[] = [
  { filtro: "sin_contestar", etiqueta: "Sin contestar" },
  { filtro: "todas", etiqueta: "Todas" },
  { filtro: "resueltas", etiqueta: "Resueltas" },
];

/** `?filtro=`: «sin_contestar» o «resueltas»; cualquier otra cosa, «todas» (como la base, 5.3). */
export function filtroDe(v: unknown): FiltroBandeja {
  return v === "sin_contestar" || v === "resueltas" ? v : "todas";
}

/** `/panel/mensajes` con `filtro` (si no es «todas») y `q` (si trae algo). */
export function hrefBandeja(filtro: FiltroBandeja, q: string | null): string {
  const qs = new URLSearchParams();
  if (filtro !== "todas") qs.set("filtro", filtro);
  if (q) qs.set("q", q);
  const s = qs.toString();
  return s ? `/panel/mensajes?${s}` : "/panel/mensajes";
}

/** «Foto» o «3 fotos». */
export function textoFotos(n: number): string {
  return n === 1 ? "Foto" : `${n} fotos`;
}

/** Con cuenta, su nombre; de invitada, «Ana · invitada» o solo «Invitada» (diseño 5.3). */
export function nombreFila(f: Pick<FilaBandeja, "nombre" | "invitada">): string {
  if (f.invitada) return f.nombre ? `${f.nombre} · invitada` : "Invitada";
  return f.nombre ?? "Clienta";
}

/** El principio del último mensaje (80 caracteres, los corta la base); si es solo de fotos, «Foto» o «N fotos». */
export function textoUltimo(f: Pick<FilaBandeja, "extracto" | "fotos">): { texto: string; soloFotos: boolean } {
  return f.extracto === "" && f.fotos > 0
    ? { texto: textoFotos(f.fotos), soloFotos: true }
    : { texto: f.extracto, soloFotos: false };
}

/** «espera hace 3 h» si está sin contestar; si no, la fecha y hora del último mensaje. */
export function cuandoFila(
  f: Pick<FilaBandeja, "esperando_desde" | "ultimo_mensaje_en">,
  ahora: number = Date.now(),
): string {
  return f.esperando_desde ? `espera ${antiguedad(f.esperando_desde, ahora)}` : fechaHoraPanel(f.ultimo_mensaje_en);
}

/** Lo que dice la bandeja vacía: los dos textos del diseño 5.3, el de «Resueltas» y el de una búsqueda. */
export function textoVacio(filtro: FiltroBandeja, q: string | null): string {
  if (q) return "Ninguna conversación coincide con tu búsqueda.";
  if (filtro === "sin_contestar") return "No hay mensajes sin contestar.";
  if (filtro === "resueltas") return "No hay conversaciones resueltas.";
  return "Todavía no hay mensajes.";
}
```

Crear `saskesita/src/app/panel/mensajes/page.tsx`:

```tsx
import Link from "next/link";
import Paginacion from "@/components/ui/Paginacion";
import { requiereRol } from "@/lib/auth/roles";
import {
  cuandoFila,
  FILTROS_BANDEJA,
  filtroDe,
  hrefBandeja,
  nombreFila,
  POR_PAGINA_BANDEJA,
  textoUltimo,
  textoVacio,
} from "@/lib/chat/bandeja";
import { leerBandeja } from "@/lib/chat/leer";
import { limpiarBusqueda } from "@/lib/panel/busqueda";
import { EncabezadoPanel } from "../_componentes/etiquetas";

/**
 * Bandeja de mensajes del panel (diseño 5.3). Solo conversaciones con al menos un mensaje, 25 por página: primero
 * las sin contestar, de la que más espera a la que menos, y después las demás por su último mensaje (el orden lo
 * da la base). Cada renglón entero enlaza a la conversación; va en negritas si tiene mensajes sin leer. Abrir la
 * bandeja no marca nada como leído.
 */
export default async function PaginaMensajes({
  searchParams,
}: {
  searchParams: Promise<{ filtro?: string; q?: string | string[]; pagina?: string }>;
}) {
  await requiereRol(["administradora", "auxiliar"]);

  const sp = await searchParams;
  const filtro = filtroDe(sp.filtro);
  const q = limpiarBusqueda(sp.q) || null;
  // Paginacion es 0-indexada; la base cuenta desde 1.
  const pagina = Math.max(0, Math.floor(Number(sp.pagina ?? 0)) || 0);
  const bandeja = await leerBandeja(filtro, q, pagina + 1);

  return (
    <div>
      <EncabezadoPanel titulo="Mensajes" subtitulo="Lo que te escriben las clientas desde la tienda web." />

      <nav aria-label="Filtrar conversaciones" className="mb-4 flex flex-wrap gap-2">
        {FILTROS_BANDEJA.map((f) => {
          const activo = f.filtro === filtro;
          return (
            <Link
              key={f.filtro}
              href={hrefBandeja(f.filtro, q)}
              aria-current={activo ? "page" : undefined}
              className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                activo ? "border-rosa-vivo bg-rosa-suave text-rosa-vivo" : "border-linea bg-white text-gris hover:border-dorado"
              }`}
            >
              {f.etiqueta}
            </Link>
          );
        })}
      </nav>

      <form role="search" method="get" action="/panel/mensajes" className="mb-5 flex flex-wrap items-center gap-2">
        {filtro !== "todas" ? <input type="hidden" name="filtro" value={filtro} /> : null}
        <label htmlFor="buscar-mensajes" className="sr-only">
          Buscar por nombre, correo o número de pedido
        </label>
        <input
          id="buscar-mensajes"
          type="search"
          name="q"
          defaultValue={q ?? ""}
          maxLength={200}
          placeholder="Buscar por nombre, correo o número de pedido"
          className="w-full max-w-md rounded-[10px] border border-linea bg-white px-3 py-2 text-sm text-tinta placeholder:text-gris focus:border-rosa-vivo"
        />
        <button
          type="submit"
          className="rounded-full border border-dorado bg-white px-4 py-1.5 text-xs text-dorado-osc transition-colors hover:bg-[#fdf6ea]"
        >
          Buscar
        </button>
      </form>

      {bandeja === null ? (
        <p role="alert" className="rounded-md border border-linea bg-white px-6 py-10 text-center text-sm text-[#9a4a4a]">
          No se pudieron leer los mensajes. Recarga la página.
        </p>
      ) : bandeja.filas.length === 0 ? (
        <p className="rounded-md border border-linea bg-white px-6 py-10 text-center text-sm text-gris">
          {textoVacio(filtro, q)}
        </p>
      ) : (
        <ul className="divide-y divide-linea overflow-hidden rounded-md border border-linea bg-white">
          {bandeja.filas.map((f) => {
            const ultimo = textoUltimo(f);
            return (
              <li key={f.id}>
                <Link
                  href={`/panel/mensajes/${f.id}`}
                  prefetch={false}
                  className={`block px-4 py-3 transition-colors hover:bg-crema ${f.sin_leer ? "font-semibold" : ""}`}
                >
                  <span className="flex flex-wrap items-baseline gap-x-3">
                    <span className="text-tinta">{nombreFila(f)}</span>
                    {f.pedido_numero ? <span className="font-mono text-xs text-gris">{f.pedido_numero}</span> : null}
                    <span className="ml-auto text-xs text-gris">{cuandoFila(f)}</span>
                  </span>
                  <span className={`mt-1 block truncate text-sm ${ultimo.soloFotos ? "text-gris" : "text-tinta"}`}>
                    {ultimo.soloFotos ? <span aria-hidden="true">🖼️ </span> : null}
                    {ultimo.texto}
                  </span>
                  {f.sin_leer ? <span className="sr-only"> · sin leer</span> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {bandeja ? (
        <Paginacion
          pagina={pagina}
          total={bandeja.total}
          porPagina={POR_PAGINA_BANDEJA}
          basePath="/panel/mensajes"
          parametros={{ ...(filtro !== "todas" ? { filtro } : {}), ...(q ? { q } : {}) }}
        />
      ) : null}
    </div>
  );
}
```

- [ ] **Step 4: Correrla y verla pasar**

Run: `npx vitest run --project unit tests/unit/chat-bandeja.test.ts`
Expected: PASS, las 12 pruebas. Los colores son los de `/panel/pedidos` y el rojo AA de `MensajesAccion` (`#9a4a4a`); axe los revisa en T10.

Run: `npx tsc --noEmit && npx eslint src/lib/chat/bandeja.ts src/app/panel/mensajes/page.tsx tests/unit/chat-bandeja.test.ts`
Expected: sin errores.

- [ ] **Step 5: Commit**

```bash
git add saskesita/src/lib/chat/bandeja.ts saskesita/src/app/panel/mensajes/page.tsx saskesita/tests/unit/chat-bandeja.test.ts
git commit -m "$(cat <<'MSG'
feat(chat): bandeja de mensajes del panel

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 6: La conversación y «Marcar como resuelta»

**Files:**
- Create: `saskesita/src/app/panel/mensajes/[id]/page.tsx`
- Create: `saskesita/src/app/panel/mensajes/[id]/_componentes/resolver.tsx`
- Modify: `saskesita/src/lib/chat/bandeja.ts` (T5). Anclas: `import type { FilaBandeja, FiltroBandeja } from "./tipos";` y el final del archivo.
- Modify (test): `saskesita/tests/unit/chat-bandeja.test.ts` (T5). Anclas:
  - `  leerBandeja: vi.fn(),`;
  - `vi.mock("@/lib/chat/leer", () => ({ leerBandeja: m.leerBandeja }));`;
  - `import { buscar, texto } from "./_arnes-react";`;
  - las líneas `  POR_PAGINA_BANDEJA,` y `  textoFotos,` del `import` de `@/lib/chat/bandeja`;
  - el final del archivo.

**Interfaces:**
- Consumes:
  - `leerConversacionPanel` (T2), `vistaDePanel` (T4) y `resolverConversacionAction` (T2);
  - `Conversacion` y `PropsConversacion` (5.9, P3·T5) y `obtenerConfigCheckout` (`src/lib/datos/config-publica.ts:166`, campo `pedidoConfiableActivo`);
  - `useAccionPanel`, `MensajesAccion` y `CLASES` (`src/app/panel/_componentes/accion-panel.tsx:31`, `:58`, `:87`);
  - `formatearInstante` (`src/lib/fechas.ts:16`).
- Produces: la página `/panel/mensajes/[id]` (diseño 5.4), `Resolver` y `textoResuelta`.

Detalles que el diseño no fija y esta tarea decide:
- El encabezado lleva el nombre de la clienta («Invitada» o «Clienta» sin nombre) y, de subtítulo, «Con cuenta» o «Invitada».
- Arriba de la conversación va «← Volver a Mensajes».
- Al lado van dos recuadros: «Clienta» (nombre, correo, teléfono y tipo, y «Ver ficha» solo para la administradora y solo con `cliente_id`) y «Sus pedidos» (cada uno enlaza a `/panel/pedidos/<id>`; sin pedidos, «No tiene pedidos.»).
- «Marcar como resuelta» va arriba de la conversación, también con la tienda apagada (diseño 5.4). Una resuelta dice, en ese lugar, `textoResuelta`.
- Solo pasa a la caja `pedidoInicial` el `?pedido=` que está en sus pedidos. Cualquier otro valor da `null`: la página nunca toma de la URL algo que no sea suyo.
- La página no lleva `metadata`: el título queda «Panel · Saskesita».

- [ ] **Step 1: La prueba que falla**

En `saskesita/tests/unit/chat-bandeja.test.ts`:
- inmediatamente después de `  leerBandeja: vi.fn(),` van:
  ```ts
    leerConversacionPanel: vi.fn(),
    obtenerConfigCheckout: vi.fn(),
    Conversacion: vi.fn((_p: unknown) => null),
  ```
- `vi.mock("@/lib/chat/leer", () => ({ leerBandeja: m.leerBandeja }));` pasa a:
  ```ts
  vi.mock("@/lib/chat/leer", () => ({ leerBandeja: m.leerBandeja, leerConversacionPanel: m.leerConversacionPanel }));
  ```
- `import { buscar, texto } from "./_arnes-react";` pasa a:
  ```ts
  import { buscar, esperar, montar, pulsar, reiniciar, texto } from "./_arnes-react";
  ```
- en el `import` de `@/lib/chat/bandeja`, entre `  POR_PAGINA_BANDEJA,` y `  textoFotos,` va `  textoResuelta,`.
- al final del archivo:

```ts

// P4·T6 · La conversación del panel (diseño 5.4). Los vi.mock se izan: el arnés de hooks para «Marcar como
// resuelta», la acción, el diálogo, la configuración, Conversacion (de P3) y notFound.
vi.mock("react", async (o) => ({ ...(await o<typeof import("react")>()), ...(await import("./_arnes-react")).hooks }));
const chat = vi.hoisted(() => ({
  resolverConversacionAction: vi.fn(
    async (_id: string) => ({ ok: true, datos: null }) as { ok: boolean; codigo?: string; error?: string },
  ),
}));
vi.mock("@/lib/datos/acciones-chat-panel", () => chat);
vi.mock("@/app/panel/_componentes/confirmacion", () => ({ pedirConfirmacion: vi.fn(async () => true) }));
vi.mock("@/lib/datos/config-publica", () => ({ obtenerConfigCheckout: m.obtenerConfigCheckout }));
vi.mock("@/components/chat/Conversacion", () => ({ Conversacion: m.Conversacion }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
}));

const { default: PaginaConversacion } = await import("@/app/panel/mensajes/[id]/page");
const { Resolver } = await import("@/app/panel/mensajes/[id]/_componentes/resolver");
const { MensajesAccion } = await import("@/app/panel/_componentes/accion-panel");
const { vistaDePanel } = await import("@/lib/chat/vista");

describe("la conversación del panel y «Marcar como resuelta» (P4·T6)", () => {
  const CONV = "11111111-1111-4111-8111-111111111111";
  const P1 = "33333333-3333-4333-8333-333333333333";
  const P2 = "44444444-4444-4444-8444-444444444444";
  const CLIENTA = "77777777-7777-4777-8777-777777777777";
  const conversacion = (
    extra: Partial<ConversacionPanel["conversacion"]> = {},
    clienta: Partial<ConversacionPanel["clienta"]> = {},
  ): ConversacionPanel => ({
    conversacion: {
      id: CONV,
      estado: "abierta",
      resuelta_en: null,
      resuelta_por_nombre: null,
      creada_en: "2026-12-20T16:00:00Z",
      ultimo_mensaje_en: "2026-12-24T16:05:00Z",
      ultimo_autor: "clienta",
      esperando_desde: "2026-12-24T16:05:00Z",
      sin_leer: true,
      tienda_leyo_hasta: 0,
      fotos_usadas: 0,
      ...extra,
    },
    clienta: {
      nombre: "Ana López",
      email: "ana@saskesita.test",
      telefono: "744 123 4567",
      cliente_id: CLIENTA,
      invitada: false,
      ...clienta,
    },
    pedidos: [
      { id: P1, numero: "SK-01023", estado: "pagado", creado_en: "2026-12-20T16:00:00Z" },
      { id: P2, numero: "SK-01030", estado: "enviado", creado_en: "2026-12-10T16:00:00Z" },
    ],
    mensajes: [
      {
        id: 1,
        autor: "clienta",
        personal_nombre: null,
        texto: "Hola",
        creado_en: "2026-12-24T16:05:00Z",
        pedido_id: null,
        pedido_numero: null,
        fotos: [],
      },
    ],
    hay_anteriores: false,
  });
  const abrir = (sp: { pedido?: string } = {}) =>
    PaginaConversacion({ params: Promise.resolve({ id: CONV }), searchParams: Promise.resolve(sp) }) as Promise<unknown>;
  const propsConversacion = (arbol: unknown) =>
    (buscar(arbol, (n) => n.type === m.Conversacion)[0] as Nodo).props as Record<string, unknown>;
  const hayResolver = (arbol: unknown) => buscar(arbol, (n) => n.type === Resolver).length > 0;
  const recarga = vi.fn();

  beforeEach(() => {
    reiniciar();
    recarga.mockClear();
    chat.resolverConversacionAction.mockClear();
    vi.stubGlobal("window", { location: { reload: recarga, pathname: "/panel/mensajes" } });
    m.requiereRol.mockResolvedValue({ activo: true, rol: "administradora", nombre: "Luz" });
    m.leerConversacionPanel.mockResolvedValue(conversacion());
    m.obtenerConfigCheckout.mockResolvedValue({ pedidoConfiableActivo: true });
  });
  afterEach(async () => {
    await esperar();
    vi.unstubAllGlobals();
  });

  it("es de la administradora y la auxiliar; si no se puede leer, notFound", async () => {
    m.leerConversacionPanel.mockResolvedValue(null);
    await expect(abrir()).rejects.toThrow("NOT_FOUND");
    expect(m.requiereRol).toHaveBeenCalledWith(["administradora", "auxiliar"]);
    expect(m.leerConversacionPanel).toHaveBeenCalledWith(CONV);
  });

  it("le pasa a Conversacion la clave del panel, la vista, sus pedidos y el ?pedido= solo si es suyo (D19)", async () => {
    expect(propsConversacion(await abrir({ pedido: P2 }))).toEqual({
      clave: { lado: "panel", conversacionId: CONV },
      inicial: vistaDePanel(conversacion()),
      pedidos: [
        { valor: P1, etiqueta: "SK-01023" },
        { valor: P2, etiqueta: "SK-01030" },
      ],
      pedidoInicial: P2,
      apagada: false,
    });
    expect(propsConversacion(await abrir({ pedido: "55555555-5555-4555-8555-555555555555" })).pedidoInicial).toBeNull();
    expect(propsConversacion(await abrir()).pedidoInicial).toBeNull();
  });

  it("con la tienda apagada, Conversacion va con apagada y «Marcar como resuelta» sigue", async () => {
    m.obtenerConfigCheckout.mockResolvedValue({ pedidoConfiableActivo: false });
    const arbol = await abrir();
    expect(propsConversacion(arbol).apagada).toBe(true);
    expect(hayResolver(arbol)).toBe(true);
  });

  it("al lado: sus datos, «Con cuenta», sus pedidos con enlace y «Ver ficha» solo para la administradora", async () => {
    let arbol = await abrir();
    for (const t of ["Ana López", "ana@saskesita.test", "744 123 4567", "Con cuenta", "Sus pedidos"]) {
      expect(texto(arbol), t).toContain(t);
    }
    expect(enlace(arbol, `/panel/pedidos/${P1}`)).toBeDefined();
    expect(texto(enlace(arbol, `/panel/pedidos/${P2}`))).toBe("SK-01030");
    expect(texto(enlace(arbol, `/panel/clientes/${CLIENTA}`))).toBe("Ver ficha");
    expect(texto(enlace(arbol, "/panel/mensajes"))).toBe("← Volver a Mensajes");

    m.requiereRol.mockResolvedValue({ activo: true, rol: "auxiliar", nombre: "Mar" });
    arbol = await abrir();
    expect(enlace(arbol, `/panel/clientes/${CLIENTA}`)).toBeUndefined();
    expect(texto(arbol)).toContain("ana@saskesita.test");

    m.requiereRol.mockResolvedValue({ activo: true, rol: "administradora", nombre: "Luz" });
    m.leerConversacionPanel.mockResolvedValue(conversacion({}, { nombre: null, cliente_id: null, invitada: true }));
    arbol = await abrir();
    expect(texto(arbol)).toContain("Invitada");
    expect(texto(arbol)).not.toContain("Con cuenta");
    expect(buscar(arbol, (n) => n.type === m.Link && texto(n) === "Ver ficha")).toEqual([]);
  });

  it("una resuelta dice cuándo y quién, sin el botón", async () => {
    m.leerConversacionPanel.mockResolvedValue(
      conversacion({ estado: "resuelta", resuelta_en: "2026-12-24T16:15:00Z", resuelta_por_nombre: "Luz", esperando_desde: null }),
    );
    const arbol = await abrir();
    expect(texto(arbol)).toContain("Resuelta el 24/12 a las 10:15 por Luz");
    expect(hayResolver(arbol)).toBe(false);
  });

  it("textoResuelta: en hora del Centro; sin nombre, sin «por»", () => {
    expect(textoResuelta({ resuelta_en: "2026-12-24T16:15:00Z", resuelta_por_nombre: "Luz" })).toBe(
      "Resuelta el 24/12 a las 10:15 por Luz",
    );
    expect(textoResuelta({ resuelta_en: "2026-01-05T08:05:00Z", resuelta_por_nombre: null })).toBe(
      "Resuelta el 05/01 a las 02:05",
    );
    expect(textoResuelta({ resuelta_en: null, resuelta_por_nombre: null })).toBe("Resuelta");
  });

  it("«Marcar como resuelta» corre la acción y recarga (G23)", async () => {
    const a = montar(Resolver, { conversacionId: CONV });
    pulsar(a, "Marcar como resuelta");
    await esperar();
    expect(chat.resolverConversacionAction).toHaveBeenCalledWith(CONV);
    expect(recarga).toHaveBeenCalledTimes(1);
  });

  it("si falla, dice por qué y no recarga", async () => {
    chat.resolverConversacionAction.mockResolvedValueOnce({
      ok: false,
      codigo: "CHAT_NO_EXISTE",
      error: "Esa conversación ya no existe. Recarga la página.",
    });
    pulsar(montar(Resolver, { conversacionId: CONV }), "Marcar como resuelta");
    await esperar();
    const a = montar(Resolver, { conversacionId: CONV });
    const [mensajes] = buscar(a, (n) => n.type === MensajesAccion) as Nodo[];
    expect(mensajes.props?.error).toBe("Esa conversación ya no existe. Recarga la página.");
    expect(recarga).not.toHaveBeenCalled();
  });
});
```

En los `import` del principio del archivo:
- `import { beforeEach, describe, expect, it, vi } from "vitest";` pasa a `import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";`;
- `import type { FilaBandeja } from "@/lib/chat/tipos";` pasa a `import type { ConversacionPanel, FilaBandeja } from "@/lib/chat/tipos";`.

- [ ] **Step 2: Correrla y verla fallar**

Run: `npx vitest run --project unit tests/unit/chat-bandeja.test.ts`
Expected: FAIL al cargar, con `Failed to resolve import "@/app/panel/mensajes/[id]/page"`. `textoResuelta` tampoco existe todavía (`tsc` lo diría).

- [ ] **Step 3: El código mínimo**

En `saskesita/src/lib/chat/bandeja.ts`:
- `import type { FilaBandeja, FiltroBandeja } from "./tipos";` pasa a:
  ```ts
  import { formatearInstante } from "@/lib/fechas";
  import type { ConversacionPanel, FilaBandeja, FiltroBandeja } from "./tipos";
  ```
- al final del archivo:
  ```ts

  /** «Resuelta el 24/12 a las 10:15 por Luz», en hora del Centro (diseño 5.4). Sin nombre, sin «por …». */
  export function textoResuelta(
    c: Pick<ConversacionPanel["conversacion"], "resuelta_en" | "resuelta_por_nombre">,
  ): string {
    if (!c.resuelta_en) return "Resuelta";
    const dia = formatearInstante(c.resuelta_en, { day: "2-digit", month: "2-digit" });
    const hora = formatearInstante(c.resuelta_en, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    return `Resuelta el ${dia} a las ${hora}${c.resuelta_por_nombre ? ` por ${c.resuelta_por_nombre}` : ""}`;
  }
  ```

Crear `saskesita/src/app/panel/mensajes/[id]/_componentes/resolver.tsx`:

```tsx
"use client";

import { CLASES, MensajesAccion, useAccionPanel } from "@/app/panel/_componentes/accion-panel";
import { resolverConversacionAction } from "@/lib/datos/acciones-chat-panel";

/**
 * «Marcar como resuelta» (diseño 5.4): corre la acción y recarga en duro (G23). Sale aunque la tienda esté
 * apagada. La conversación se reabre sola cuando la clienta vuelve a escribir.
 */
export function Resolver({ conversacionId }: { conversacionId: string }) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  return (
    <div>
      <button
        type="button"
        className={CLASES.secundario}
        disabled={pendiente}
        onClick={() => ejecutar(() => resolverConversacionAction(conversacionId))}
      >
        Marcar como resuelta
      </button>
      <MensajesAccion pendiente={pendiente} error={error} />
    </div>
  );
}
```

Crear `saskesita/src/app/panel/mensajes/[id]/page.tsx`:

```tsx
import Link from "next/link";
import { notFound } from "next/navigation";
import { Conversacion } from "@/components/chat/Conversacion";
import { requiereRol } from "@/lib/auth/roles";
import { textoResuelta } from "@/lib/chat/bandeja";
import { leerConversacionPanel } from "@/lib/chat/leer";
import { vistaDePanel } from "@/lib/chat/vista";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { EncabezadoPanel } from "../../_componentes/etiquetas";
import { Resolver } from "./_componentes/resolver";

/**
 * Una conversación del panel (diseño 5.4). El servidor lee los 50 mensajes más nuevos sin marcarlos leídos:
 * los marca `Conversacion` cuando ya está a la vista (así el prefetch de un enlace no los marca). Con la tienda
 * apagada la caja no sale (`apagada`), pero «Marcar como resuelta» sí. La clienta, sus pedidos y «Ver ficha»
 * (solo la administradora) van al lado; abajo en el celular.
 */
function Dato({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-gris">{etiqueta}</dt>
      <dd className="break-all text-tinta">{children}</dd>
    </div>
  );
}

export default async function PaginaConversacion({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ pedido?: string | string[] }>;
}) {
  const personal = await requiereRol(["administradora", "auxiliar"]);
  const { id } = await params;
  const { pedido } = await searchParams;

  const [c, config] = await Promise.all([leerConversacionPanel(id), obtenerConfigCheckout()]);
  if (!c) notFound();

  const { conversacion, clienta } = c;
  const nombre = clienta.nombre ?? (clienta.invitada ? "Invitada" : "Clienta");
  const tipo = clienta.invitada ? "Invitada" : "Con cuenta";
  const pedidos = c.pedidos.map((p) => ({ valor: p.id, etiqueta: p.numero }));
  // Solo uno de sus pedidos: la página nunca toma de la URL algo que no sea de esta conversación.
  const pedidoInicial = typeof pedido === "string" && pedidos.some((p) => p.valor === pedido) ? pedido : null;

  return (
    <div>
      <Link href="/panel/mensajes" className="mb-4 inline-block text-sm text-dorado-osc hover:underline">
        ← Volver a Mensajes
      </Link>
      <EncabezadoPanel titulo={nombre} subtitulo={tipo} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <section aria-labelledby="titulo-conversacion" className="min-w-0 rounded-md border border-linea bg-white p-4 md:p-6">
          <h2 id="titulo-conversacion" className="sr-only">
            Conversación
          </h2>
          <div className="mb-4">
            {conversacion.estado === "resuelta" ? (
              <p className="text-sm text-gris">{textoResuelta(conversacion)}</p>
            ) : (
              <Resolver conversacionId={conversacion.id} />
            )}
          </div>
          <Conversacion
            clave={{ lado: "panel", conversacionId: conversacion.id }}
            inicial={vistaDePanel(c)}
            pedidos={pedidos}
            pedidoInicial={pedidoInicial}
            apagada={!config.pedidoConfiableActivo}
          />
        </section>

        <aside className="space-y-4">
          <section aria-labelledby="titulo-clienta" className="rounded-md border border-linea bg-white p-5">
            <h2 id="titulo-clienta" className="mb-3 font-serif text-lg text-tinta">
              Clienta
            </h2>
            <dl className="space-y-2 text-sm">
              <Dato etiqueta="Nombre">{nombre}</Dato>
              <Dato etiqueta="Correo">{clienta.email ?? "—"}</Dato>
              <Dato etiqueta="Teléfono">{clienta.telefono ?? "—"}</Dato>
              <Dato etiqueta="Tipo">{tipo}</Dato>
            </dl>
            {personal.rol === "administradora" && clienta.cliente_id ? (
              <Link
                href={`/panel/clientes/${clienta.cliente_id}`}
                className="mt-3 inline-block text-sm text-dorado-osc hover:underline"
              >
                Ver ficha
              </Link>
            ) : null}
          </section>

          <section aria-labelledby="titulo-sus-pedidos" className="rounded-md border border-linea bg-white p-5">
            <h2 id="titulo-sus-pedidos" className="mb-3 font-serif text-lg text-tinta">
              Sus pedidos
            </h2>
            {c.pedidos.length === 0 ? (
              <p className="text-sm text-gris">No tiene pedidos.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {c.pedidos.map((p) => (
                  <li key={p.id}>
                    <Link href={`/panel/pedidos/${p.id}`} className="font-mono text-dorado-osc hover:underline">
                      {p.numero}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Correrla y verla pasar**

Run: `npx vitest run --project unit tests/unit/chat-bandeja.test.ts`
Expected: PASS, las 12 de T5 y las 8 nuevas.

Run: `npx tsc --noEmit && npx eslint src/lib/chat/bandeja.ts "src/app/panel/mensajes/[id]/page.tsx" "src/app/panel/mensajes/[id]/_componentes/resolver.tsx" tests/unit/chat-bandeja.test.ts`
Expected: sin errores.

- [ ] **Step 5: Commit**

```bash
git add saskesita/src/lib/chat/bandeja.ts "saskesita/src/app/panel/mensajes/[id]/page.tsx" "saskesita/src/app/panel/mensajes/[id]/_componentes/resolver.tsx" saskesita/tests/unit/chat-bandeja.test.ts
git commit -m "$(cat <<'MSG'
feat(chat): conversación del panel y «Marcar como resuelta»

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 7: «Mensajes de este pedido» y «Escribirle a la clienta»

**Files:**
- Create: `saskesita/src/app/panel/_componentes/escribirle-clienta.tsx`
- Create: `saskesita/src/app/panel/pedidos/[id]/_componentes/mensajes-pedido.tsx`
- Modify: `saskesita/src/app/panel/pedidos/[id]/page.tsx`. Anclas (sección 6 del contrato y D41):
  - `import { requiereRol } from "@/lib/auth/roles";` (`:4`), `import { preventaCaida } from "@/lib/datos/comprobantes-admin";` (`:7`) e `import { HistorialPedido } from "./_componentes/historial-pedido";` (`:38`), para los `import` nuevos;
  - `  const [extras, accesos] = await Promise.all([` (`:128`) y `    resumirAccesos(servidor, pedido.id),` (`:130`);
  - las dos líneas `          <section className={SECCION}>` y `            <h2 className={TITULO}>Acciones</h2>` (`:512-513`).
- Modify: `saskesita/src/app/panel/clientes/[id]/page.tsx`. Anclas:
  - `import { obtenerFichaClienta, pedidosDeClientaPanel } from "@/lib/datos/clientas-admin";` (`:4`) e `import { EncabezadoPanel } from "../../_componentes/etiquetas";` (`:9`);
  - `  const pedidos = await pedidosDeClientaPanel(id);` (`:39`);
  - las dos líneas `            <Dato etiqueta="Alta">{fechaLarga(ficha.creadoEn)}</Dato>` y `          </dl>` (`:58-59`).
- Modify (test): `saskesita/tests/unit/panel-vistas.test.ts`. Ancla: el final del archivo (un `describe` por tarea; el mock va ahí mismo, porque `vi.mock` se iza).
- Modify (test): `saskesita/tests/unit/panel-ficha-clienta.test.ts`. Anclas:
  - `  listarClientes: vi.fn(),` (`:17`) y `vi.mock("@/lib/datos/reportes-admin", () => ({ listarClientes: m.listarClientes }));` (`:24`);
  - `  m.pedidosDeClientaPanel.mockResolvedValue([]);` (`:105`);
  - `    expect(m.pedidosDeClientaPanel).not.toHaveBeenCalled();` (`:114`);
  - el `});` que cierra `describe("ficha de clienta", () => {` (el último del archivo).

  La ficha ahora importa `config-publica` y `escribirle-clienta`: sin sus dobles, esta prueba se rompe. Se arregla aquí (contrato, «Si algo se rompe», 1).

**Interfaces:**
- Consumes: `abrirConversacionAction` y `mensajesDePedidoPanel` (T2); `MensajesDePedido` y `MensajeDePedido` (5.8); `textoFotos` (T5); `obtenerConfigCheckout`; `conFallo` (`src/lib/errores/codigos.ts:270`); `MensajesAccion` y `CLASES`; `fechaHoraPanel`.
- Produces: `EscribirleClienta` y `destinoConversacion`, `MensajesPedido`, y en el detalle del pedido las variables `mensajesPedido` y `config` del `Promise.all` (D41), que usa P6·T7.

Detalles que el diseño no fija y esta tarea decide:
- **«Escribirle a la clienta»:**
  - en el pedido manda `{ clienteId: null, pedidoId }`: la base encuentra la conversación de la cuenta dueña o la de la invitada (5.3, 17);
  - en la ficha manda `{ clienteId, pedidoId: null }`;
  - con éxito navega a `destinoConversacion(id, pedidoId)` con `window.location.assign` (D17, G23);
  - un error sale con `MensajesAccion`, bajo el botón.
- **«Mensajes de este pedido»:**
  - cada mensaje dice quién lo escribió: «La clienta», o «Saskesita · contestó Luz» (o «Saskesita») como `vistaDePanel`. Lleva la fecha y la hora;
  - uno con solo fotos dice «Foto» o «2 fotos» (diseño 5.5);
  - uno con texto y fotos lleva « · Foto» o « · 2 fotos» al final, en gris;
  - «Abrir la conversación» sale si ya hay conversación y lleva `?pedido=<id>`, para que la caja abra con ese pedido marcado.
- **Textos nuevos del panel:** «Todavía no hay mensajes sobre este pedido.» y «No se pudieron leer los mensajes de este pedido.».

- [ ] **Step 1: Las pruebas que fallan**

Al final de `saskesita/tests/unit/panel-vistas.test.ts`:

```ts

// P4·T7 · «Escribirle a la clienta» y «Mensajes de este pedido» (diseño 5.5; D17, D41). vi.mock se iza: el
// doble de las acciones del chat del panel vale para todo el archivo (P6·T7 lo cambia).
const chatPanel = vi.hoisted(() => ({
  abrirConversacionAction: vi.fn(
    async (_e: unknown) =>
      ({ ok: true, datos: { id: "c1" } }) as { ok: boolean; datos?: { id: string }; codigo?: string; error?: string },
  ),
}));
vi.mock("@/lib/datos/acciones-chat-panel", () => chatPanel);

const { EscribirleClienta, destinoConversacion } = await import("@/app/panel/_componentes/escribirle-clienta");
const { MensajesPedido } = await import("@/app/panel/pedidos/[id]/_componentes/mensajes-pedido");

describe("Chat · «Escribirle a la clienta» y «Mensajes de este pedido» (P4·T7)", () => {
  const asignar = vi.fn();
  beforeEach(() => {
    asignar.mockClear();
    chatPanel.abrirConversacionAction.mockClear();
    (window.location as unknown as { assign: (u: string) => void }).assign = asignar;
  });

  it("desde el pedido: abre (o reutiliza) la conversación y lleva a ella con el pedido marcado, sin recargar", async () => {
    const a = montar(EscribirleClienta, { clienteId: null, pedidoId: "p1" });
    pulsar(a, "Escribirle a la clienta");
    await esperar();
    expect(chatPanel.abrirConversacionAction).toHaveBeenCalledWith({ clienteId: null, pedidoId: "p1" });
    expect(asignar).toHaveBeenCalledWith("/panel/mensajes/c1?pedido=p1");
    expect(recarga).not.toHaveBeenCalled();
  });

  it("desde la ficha: con la clienta y sin pedido", async () => {
    pulsar(montar(EscribirleClienta, { clienteId: "cl1", pedidoId: null }), "Escribirle a la clienta");
    await esperar();
    expect(chatPanel.abrirConversacionAction).toHaveBeenCalledWith({ clienteId: "cl1", pedidoId: null });
    expect(asignar).toHaveBeenCalledWith("/panel/mensajes/c1");
  });

  it("si falla, dice por qué bajo el botón y no navega; si la acción rechaza, el texto genérico", async () => {
    chatPanel.abrirConversacionAction.mockResolvedValueOnce({
      ok: false,
      codigo: "CHAT_NO_DISPONIBLE",
      error: "Los mensajes todavía no están disponibles. Escríbenos por WhatsApp.",
    });
    pulsar(montar(EscribirleClienta, { clienteId: null, pedidoId: "p1" }), "Escribirle a la clienta");
    await esperar();
    let a = montar(EscribirleClienta, { clienteId: null, pedidoId: "p1" });
    expect(error(a)).toBe("Los mensajes todavía no están disponibles. Escríbenos por WhatsApp.");

    chatPanel.abrirConversacionAction.mockRejectedValueOnce(new Error("red caída"));
    pulsar(a, "Escribirle a la clienta");
    await esperar();
    a = montar(EscribirleClienta, { clienteId: null, pedidoId: "p1" });
    expect(error(a)).toBe("No pudimos completar la acción. Inténtalo de nuevo.");
    expect(asignar).not.toHaveBeenCalled();
  });

  it("destinoConversacion: con el pedido en ?pedido=, sin él la conversación sola", () => {
    expect(destinoConversacion("c1", "p 1")).toBe("/panel/mensajes/c1?pedido=p%201");
    expect(destinoConversacion("c1", null)).toBe("/panel/mensajes/c1");
  });

  it("«Mensajes de este pedido»: quién escribió, el texto o «Foto»/«N fotos», «Abrir la conversación» y el botón", () => {
    const arbol = MensajesPedido({
      pedidoId: "p1",
      encendida: true,
      datos: {
        conversacion_id: "c1",
        mensajes: [
          { id: 3, autor: "tienda", personal_nombre: "Luz", texto: "Ya va en camino.", creado_en: "2026-12-24T16:20:00Z", fotos: 0 },
          { id: 2, autor: "clienta", personal_nombre: null, texto: "", creado_en: "2026-12-24T16:10:00Z", fotos: 1 },
          { id: 1, autor: "clienta", personal_nombre: null, texto: "Mira la caja", creado_en: "2026-12-24T16:05:00Z", fotos: 2 },
        ],
      },
    });
    const t = texto(arbol);
    for (const s of [
      "Mensajes de este pedido",
      `Saskesita · contestó Luz · ${fechaHoraPanel("2026-12-24T16:20:00Z")}`,
      "Ya va en camino.",
      `La clienta · ${fechaHoraPanel("2026-12-24T16:10:00Z")}`,
      "Foto",
      "Mira la caja · 2 fotos",
    ]) {
      expect(t, s).toContain(s);
    }
    const [abrirla] = buscar(arbol, (n) => n.props?.href === "/panel/mensajes/c1?pedido=p1");
    expect(texto(abrirla)).toBe("Abrir la conversación");
    const [boton] = buscar(arbol, (n) => n.type === EscribirleClienta);
    expect(props(boton)).toEqual({ clienteId: null, pedidoId: "p1" });
  });

  it("«Mensajes de este pedido» vacío, sin conversación, con la tienda apagada o con la lectura caída", () => {
    let arbol = MensajesPedido({ pedidoId: "p1", encendida: false, datos: { conversacion_id: null, mensajes: [] } });
    expect(texto(arbol)).toContain("Todavía no hay mensajes sobre este pedido.");
    expect(buscar(arbol, (n) => typeof n.props?.href === "string")).toEqual([]);
    expect(buscar(arbol, (n) => n.type === EscribirleClienta)).toEqual([]);
    arbol = MensajesPedido({ pedidoId: "p1", encendida: true, datos: null });
    expect(texto(arbol)).toContain("No se pudieron leer los mensajes de este pedido.");
    expect(buscar(arbol, (n) => n.type === EscribirleClienta)).toHaveLength(1);
  });

  it("el detalle del pedido lee los mensajes y la configuración en su Promise.all y pone el recuadro antes de «Acciones» (D41)", () => {
    const pagina = readFileSync(join(process.cwd(), "src/app/panel/pedidos/[id]/page.tsx"), "utf8").replace(/\s+/g, " ");
    // P6·T7 suma `paraConstancia` al final de los dos: la prueba lo deja pasar.
    expect(pagina).toMatch(/const \[extras, accesos, mensajesPedido, config(, \w+)*\] = await Promise\.all\(\[/);
    expect(pagina).toContain("resumirAccesos(servidor, pedido.id), mensajesDePedidoPanel(pedido.id), obtenerConfigCheckout(),");
    expect(pagina).toContain(
      '<MensajesPedido datos={mensajesPedido} pedidoId={pedido.id} encendida={config.pedidoConfiableActivo} /> <section className={SECCION}> <h2 className={TITULO}>Acciones</h2>',
    );
  });
});
```

En `saskesita/tests/unit/panel-ficha-clienta.test.ts`:
- inmediatamente después de `  listarClientes: vi.fn(),` va `  obtenerConfigCheckout: vi.fn(),`;
- inmediatamente después de `vi.mock("@/lib/datos/reportes-admin", () => ({ listarClientes: m.listarClientes }));` va:
  ```ts
  // Chat (P4·T7): «Escribirle a la clienta» sale con la tienda encendida; el botón es de cliente.
  vi.mock("@/lib/datos/config-publica", () => ({ obtenerConfigCheckout: m.obtenerConfigCheckout }));
  vi.mock("@/app/panel/_componentes/escribirle-clienta", async () => {
    const { createElement: ce } = await import("react");
    return {
      EscribirleClienta: (p: { clienteId: string | null; pedidoId: string | null }) =>
        ce("button", { "data-escribirle": `${p.clienteId}|${p.pedidoId}` }, "Escribirle a la clienta"),
    };
  });
  ```
- inmediatamente después de `  m.pedidosDeClientaPanel.mockResolvedValue([]);` va `  m.obtenerConfigCheckout.mockResolvedValue({ pedidoConfiableActivo: true });`;
- inmediatamente después de `    expect(m.pedidosDeClientaPanel).not.toHaveBeenCalled();` va `    expect(m.obtenerConfigCheckout).not.toHaveBeenCalled();`;
- inmediatamente antes del `});` que cierra `describe("ficha de clienta", () => {`:
  ```ts

    it("con la tienda encendida, «Escribirle a la clienta» va en sus datos, con la clienta y sin pedido (diseño 5.5)", async () => {
      const h = await ficha();
      expect(h).toContain('data-escribirle="c1|null"');
      expect(h.indexOf("Escribirle a la clienta")).toBeGreaterThan(h.indexOf("Datos"));
      expect(h.indexOf("Escribirle a la clienta")).toBeLessThan(h.indexOf("Saldo a favor y puntos"));
      m.obtenerConfigCheckout.mockResolvedValue({ pedidoConfiableActivo: false });
      expect(await ficha()).not.toContain("Escribirle a la clienta");
    });
  ```

- [ ] **Step 2: Correrlas y verlas fallar**

Run: `npx vitest run --project unit tests/unit/panel-vistas.test.ts tests/unit/panel-ficha-clienta.test.ts`
Expected: FAIL.
- `panel-vistas.test.ts` no carga: `Failed to resolve import "@/app/panel/_componentes/escribirle-clienta"`.
- `panel-ficha-clienta.test.ts`: la prueba nueva falla con `expected '<div>…' to contain 'data-escribirle="c1|null"'`. Las demás pasan.

- [ ] **Step 3: El código mínimo**

Crear `saskesita/src/app/panel/_componentes/escribirle-clienta.tsx`:

```tsx
"use client";

import { useState, useTransition } from "react";
import { abrirConversacionAction } from "@/lib/datos/acciones-chat-panel";
import { conFallo } from "@/lib/errores/codigos";
import { CLASES, MensajesAccion } from "./accion-panel";

/** `/panel/mensajes/<id>`, con `?pedido=<id del pedido>` si lo hay (diseño 5.5). */
export function destinoConversacion(id: string, pedidoId: string | null): string {
  return pedidoId ? `/panel/mensajes/${id}?pedido=${encodeURIComponent(pedidoId)}` : `/panel/mensajes/${id}`;
}

/**
 * «Escribirle a la clienta» (diseño 5.5), en el detalle del pedido y en la ficha. Abre la conversación (si no
 * existe la crea vacía; el primer mensaje lo escribe la persona) y lleva a ella con una navegación dura: la
 * acción no redirige (D17) y el panel no usa router.refresh (G23). Solo sale con la tienda encendida.
 */
export function EscribirleClienta({ clienteId, pedidoId }: { clienteId: string | null; pedidoId: string | null }) {
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function abrir() {
    setError(null);
    iniciar(async () => {
      const r = await conFallo(abrirConversacionAction({ clienteId, pedidoId }));
      if (!r.ok) {
        setError(r.error);
        return;
      }
      window.location.assign(destinoConversacion(r.datos.id, pedidoId));
    });
  }

  return (
    <div>
      <button type="button" className={CLASES.secundario} disabled={pendiente} onClick={abrir}>
        Escribirle a la clienta
      </button>
      <MensajesAccion pendiente={pendiente} error={error} />
    </div>
  );
}
```

Crear `saskesita/src/app/panel/pedidos/[id]/_componentes/mensajes-pedido.tsx`:

```tsx
import Link from "next/link";
import { EscribirleClienta } from "@/app/panel/_componentes/escribirle-clienta";
import { textoFotos } from "@/lib/chat/bandeja";
import type { MensajeDePedido, MensajesDePedido } from "@/lib/chat/tipos";
import { fechaHoraPanel } from "@/lib/comprobantes/revision";

const SECCION = "rounded-md border border-linea bg-white p-6";
const TITULO = "mb-4 font-serif text-lg text-tinta";

/** Quién lo escribió, como lo firma la conversación del panel (vistaDePanel). */
function quien(m: MensajeDePedido): string {
  if (m.autor === "clienta") return "La clienta";
  return m.personal_nombre ? `Saskesita · contestó ${m.personal_nombre}` : "Saskesita";
}

/**
 * «Mensajes de este pedido» (diseño 5.5): los 5 más recientes marcados con el pedido (de invitada, los de su
 * conversación). Uno con solo fotos dice «Foto» o «2 fotos»: las fotos se ven al abrir la conversación. Con la
 * tienda apagada no sale «Escribirle a la clienta».
 */
export function MensajesPedido({
  datos,
  pedidoId,
  encendida,
}: {
  datos: MensajesDePedido | null;
  pedidoId: string;
  encendida: boolean;
}) {
  return (
    <section aria-labelledby="titulo-mensajes-pedido" className={SECCION}>
      <h2 id="titulo-mensajes-pedido" className={TITULO}>
        Mensajes de este pedido
      </h2>
      {datos === null ? (
        <p className="text-sm text-gris">No se pudieron leer los mensajes de este pedido.</p>
      ) : datos.mensajes.length === 0 ? (
        <p className="text-sm text-gris">Todavía no hay mensajes sobre este pedido.</p>
      ) : (
        <ol className="space-y-3 text-sm">
          {datos.mensajes.map((m) => (
            <li key={m.id}>
              <p className="text-xs text-gris">
                {quien(m)} · {fechaHoraPanel(m.creado_en)}
              </p>
              {m.texto ? (
                <p className="whitespace-pre-wrap break-words text-tinta">
                  {m.texto}
                  {m.fotos > 0 ? <span className="text-gris"> · {textoFotos(m.fotos)}</span> : null}
                </p>
              ) : (
                <p className="text-gris">{textoFotos(m.fotos)}</p>
              )}
            </li>
          ))}
        </ol>
      )}
      <div className="mt-4 flex flex-wrap items-start gap-3">
        {datos?.conversacion_id ? (
          <Link
            href={`/panel/mensajes/${datos.conversacion_id}?pedido=${encodeURIComponent(pedidoId)}`}
            className="py-1.5 text-sm text-dorado-osc hover:underline"
          >
            Abrir la conversación
          </Link>
        ) : null}
        {encendida ? <EscribirleClienta clienteId={null} pedidoId={pedidoId} /> : null}
      </div>
    </section>
  );
}
```

En `saskesita/src/app/panel/pedidos/[id]/page.tsx`:
- inmediatamente después de `import { requiereRol } from "@/lib/auth/roles";` va `import { mensajesDePedidoPanel } from "@/lib/chat/leer";`;
- inmediatamente después de `import { preventaCaida } from "@/lib/datos/comprobantes-admin";` va `import { obtenerConfigCheckout } from "@/lib/datos/config-publica";`;
- inmediatamente después de `import { HistorialPedido } from "./_componentes/historial-pedido";` va `import { MensajesPedido } from "./_componentes/mensajes-pedido";`;
- `  const [extras, accesos] = await Promise.all([` pasa a:
  ```tsx
    const [extras, accesos, mensajesPedido, config] = await Promise.all([
  ```
- inmediatamente después de `    resumirAccesos(servidor, pedido.id),` van:
  ```tsx
      mensajesDePedidoPanel(pedido.id),
      obtenerConfigCheckout(),
  ```
- inmediatamente antes de las dos líneas `          <section className={SECCION}>` y `            <h2 className={TITULO}>Acciones</h2>` va:
  ```tsx
            <MensajesPedido datos={mensajesPedido} pedidoId={pedido.id} encendida={config.pedidoConfiableActivo} />

  ```

En `saskesita/src/app/panel/clientes/[id]/page.tsx`:
- inmediatamente después de `import { obtenerFichaClienta, pedidosDeClientaPanel } from "@/lib/datos/clientas-admin";` va `import { obtenerConfigCheckout } from "@/lib/datos/config-publica";`;
- inmediatamente antes de `import { EncabezadoPanel } from "../../_componentes/etiquetas";` va `import { EscribirleClienta } from "../../_componentes/escribirle-clienta";`;
- `  const pedidos = await pedidosDeClientaPanel(id);` pasa a:
  ```tsx
    // La configuración, también después de la ficha: un id que no existe no pide nada más.
    const [pedidos, config] = await Promise.all([pedidosDeClientaPanel(id), obtenerConfigCheckout()]);
  ```
- después de las dos líneas `            <Dato etiqueta="Alta">{fechaLarga(ficha.creadoEn)}</Dato>` y `          </dl>` va:
  ```tsx
            {/* Chat (diseño 5.5): con la tienda apagada no sale. */}
            {config.pedidoConfiableActivo ? (
              <div className="mt-4">
                <EscribirleClienta clienteId={ficha.id} pedidoId={null} />
              </div>
            ) : null}
  ```

- [ ] **Step 4: Correrlas y verlas pasar**

Run: `npx vitest run --project unit tests/unit/panel-vistas.test.ts tests/unit/panel-ficha-clienta.test.ts tests/unit/contraste-panel.test.ts`
Expected: PASS. `panel-vistas` suma 7 a las que ya tenía; `panel-ficha-clienta` suma 1; `contraste-panel.test.ts`, que lee la misma página del pedido, sigue en verde.

Run: `npx tsc --noEmit && npx eslint src/app/panel/_componentes/escribirle-clienta.tsx "src/app/panel/pedidos/[id]/_componentes/mensajes-pedido.tsx" "src/app/panel/pedidos/[id]/page.tsx" "src/app/panel/clientes/[id]/page.tsx" tests/unit/panel-vistas.test.ts tests/unit/panel-ficha-clienta.test.ts`
Expected: sin errores.

- [ ] **Step 5: Commit**

```bash
git add saskesita/src/app/panel/_componentes/escribirle-clienta.tsx "saskesita/src/app/panel/pedidos/[id]/_componentes/mensajes-pedido.tsx" "saskesita/src/app/panel/pedidos/[id]/page.tsx" "saskesita/src/app/panel/clientes/[id]/page.tsx" saskesita/tests/unit/panel-vistas.test.ts saskesita/tests/unit/panel-ficha-clienta.test.ts
git commit -m "$(cat <<'MSG'
feat(chat): «Mensajes de este pedido» y «Escribirle a la clienta» en el panel

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```


### Task 8: El caso de la tarjeta de «Hoy»

**Files:**
- Modify: `saskesita/src/lib/hoy/tareas.ts`. Anclas (5.10 del contrato):
  - el cierre de `antiguedad` (las dos líneas `  return dias === 1 ? "hace 1 día" : \`hace ${dias} días\`;` y `}`), para `cuantoLleva`;
  - la función `textoCaso` completa (`function textoCaso(clave: ClaveCola, caso: CasoCola, rol: Rol, ahora: number): NonNullable<Tarjeta["caso"]> {` hasta su `}`), que se reemplaza.
  - No toca `ClaveCola`, `DefCola`, `COLAS` ni `TARJETAS`: los dejó P2·T4 (D8).
- Modify (test): `saskesita/tests/unit/hoy-tareas.test.ts`. Anclas: `  colasVisibles,` en el `import` de `@/lib/hoy/tareas` y el final del archivo.
- Modify (test): `saskesita/tests/hoy-colas.admin.spec.ts`. Anclas:
  - `import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";`;
  - `import { credencialesPresentes } from "./helpers/entorno";`;
  - `import { COLAS, type ClaveCola } from "../src/lib/hoy/tareas";`;
  - el `});` que cierra `test.describe("E2E · H5: «Hoy» con sus colas y su semáforo (P2/4)", () => {` (el último del archivo).

**Interfaces:**
- Consumes: `ClaveCola` con `"mensajes_sin_contestar"`, `DefCola.caso` con `"conversacion"`, `COLAS.mensajes_sin_contestar` y la tarjeta `mensajes` de `TARJETAS` (P2·T4); `PERMISOS_POR_SECCION.mensajes` (P2·T4); `sembrarConversacion`, `sembrarMensaje` y `fijarMarcas` (`tests/helpers/chat.ts`, P1·T1); la página de la conversación (T6).
- Produces: `cuantoLleva(desdeIso, ahora?)` y el caso de la tarjeta «Mensajes sin contestar»: «el más viejo lleva 5 h», que enlaza a `/panel/mensajes/<id>` para la administradora y la auxiliar (diseño 11).

Detalles que el diseño no fija y esta tarea decide:
- El `switch (def.caso)` vive en `destinoCaso`, una función de una sola cosa (sección y pantalla), y `textoCaso` la llama. Así, un caso nuevo que no se agregue al `switch` no compila (TypeScript revisa que el `switch` cubra la unión).
- Si la conversación llegara sin `desde`, el caso dice `etiqueta` (que es nula: queda vacío), igual que hoy un caso sin fecha. `tareas_hoy` nunca la manda así (P2·T4: `where c.esperando_desde is not null`).

- [ ] **Step 1: La prueba que falla**

En `saskesita/tests/unit/hoy-tareas.test.ts`, inmediatamente después de `  colasVisibles,` (en el `import` de `@/lib/hoy/tareas`) va:

```ts
  cuantoLleva,
```

Al final del archivo:

```ts

// P4·T8 · el caso de «Mensajes sin contestar» (diseño 11; contrato 5.10).
describe("el caso de «Mensajes sin contestar»", () => {
  const sinContestar = (desde: string | null) =>
    cola("mensajes_sin_contestar", 3, {
      rojos: 1,
      caso: { id: "c9", etiqueta: null, desde, vence: null, telefono: null },
    });

  it("cuantoLleva es antiguedad sin «hace»", () => {
    expect(cuantoLleva(hace(0.5), AHORA)).toBe("30 min");
    expect(cuantoLleva(hace(5), AHORA)).toBe("5 h");
    expect(cuantoLleva(hace(30), AHORA)).toBe("1 día");
    expect(cuantoLleva(hace(73), AHORA)).toBe("3 días");
    // Un reloj adelantado no da minutos negativos (como antiguedad).
    expect(cuantoLleva(hace(-1), AHORA)).toBe("0 min");
  });

  it("dice cuánto lleva el más viejo y enlaza a su conversación, para la administradora y la auxiliar", () => {
    for (const rol of ["administradora", "auxiliar"] as const) {
      const [t] = armarTarjetas([sinContestar(hace(5))], rol, AHORA);
      expect(t, rol).toMatchObject({
        clave: "mensajes",
        titulo: "Mensajes sin contestar",
        accion: "Ver",
        href: "/panel/mensajes?filtro=sin_contestar",
        total: 3,
        semaforo: "rojo",
        detalle: "3 sin contestar",
      });
      expect(t.caso, rol).toEqual({ texto: "el más viejo lleva 5 h", href: "/panel/mensajes/c9", whatsapp: null });
    }
  });

  it("al almacén no le enlaza la conversación (Mensajes no es suyo)", () => {
    const [t] = armarTarjetas([sinContestar(hace(49))], "almacen", AHORA);
    expect(t.caso).toEqual({ texto: "el más viejo lleva 2 días", href: null, whatsapp: null });
  });

  it("los casos de pedido y de producto dicen y enlazan lo mismo que antes del chat", () => {
    const caso = { etiqueta: "SK-01019", desde: hace(49), vence: null, telefono: null };
    const pedido = (rol: "administradora" | "auxiliar" | "almacen") =>
      armarTarjetas([cola("comprobantes", 1, { caso: { id: "p1", ...caso } })], rol, AHORA)[0].caso;
    expect(pedido("administradora")).toEqual({ texto: "el más viejo: SK-01019, hace 2 días", href: "/panel/pedidos/p1", whatsapp: null });
    expect(pedido("auxiliar")?.href).toBe("/panel/pedidos/p1");
    expect(pedido("almacen")?.href).toBeNull();

    const producto = (rol: "administradora" | "auxiliar" | "almacen") =>
      armarTarjetas([cola("sin_foto", 1, { caso: { id: "x1", ...caso, etiqueta: "Figura" } })], rol, AHORA)[0].caso;
    expect(producto("administradora")).toEqual({
      texto: "el más viejo: Figura, hace 2 días",
      href: "/panel/productos/x1/editar",
      whatsapp: null,
    });
    expect(producto("auxiliar")?.href).toBeNull();
    expect(producto("almacen")?.href).toBeNull();
  });
});
```

- [ ] **Step 2: Correrla y verla fallar**

Run: `npx vitest run --project unit tests/unit/hoy-tareas.test.ts`
Expected: FAIL en tres de las cuatro nuevas:
- «cuantoLleva es antiguedad sin «hace»», con `TypeError: cuantoLleva is not a function`;
- «dice cuánto lleva el más viejo…», porque el texto es `el más viejo: , hace 5 h` y el enlace de la administradora es `/panel/productos/c9/editar`;
- «al almacén no le enlaza…», por el mismo texto.

La de pedido y producto pasa desde ahora (es la red de lo que no debe cambiar). Las demás del archivo siguen en verde.

- [ ] **Step 3: El código**

En `saskesita/src/lib/hoy/tareas.ts`, inmediatamente después de las dos líneas `  return dias === 1 ? "hace 1 día" : \`hace ${dias} días\`;` y `}` (el cierre de `antiguedad`) va:

```ts

/** Lo mismo que `antiguedad`, sin «hace»: «5 h», «1 día» (diseño 11: «el más viejo lleva 5 h»). */
export function cuantoLleva(desdeIso: string, ahora: number = Date.now()): string {
  return antiguedad(desdeIso, ahora).slice("hace ".length);
}
```

La función `textoCaso` completa se reemplaza por:

```ts
/** A qué sección pertenece el caso más viejo de una cola y qué pantalla lo abre. */
function destinoCaso(tipo: DefCola["caso"], id: string): { seccion: Seccion; href: string } {
  switch (tipo) {
    case "pedido":
      return { seccion: "pedidos", href: `/panel/pedidos/${id}` };
    case "producto":
      return { seccion: "productos", href: `/panel/productos/${id}/editar` };
    case "conversacion":
      return { seccion: "mensajes", href: `/panel/mensajes/${id}` };
  }
}

function textoCaso(clave: ClaveCola, caso: CasoCola, rol: Rol, ahora: number): NonNullable<Tarjeta["caso"]> {
  const def = COLAS[clave];
  const quien = caso.etiqueta ?? "";
  // La conversación no trae nombre ni teléfono a «Hoy» (P2·T4): solo cuánto lleva esperando (diseño 11).
  const texto =
    def.caso === "conversacion"
      ? caso.desde
        ? `el más viejo lleva ${cuantoLleva(caso.desde, ahora)}`
        : quien
      : caso.vence && def.vence
        ? `${quien} · ${def.vence} ${fechaHoraPanel(caso.vence)}`
        : caso.desde
          ? `el más viejo: ${quien}, ${antiguedad(caso.desde, ahora)}`
          : quien;
  // Sin enlace si el rol no puede abrir esa pantalla (la auxiliar no edita productos; el almacén no abre pedidos
  // ni mensajes).
  const destino = caso.id ? destinoCaso(def.caso, caso.id) : null;
  const href = destino && PERMISOS_POR_SECCION[destino.seccion].includes(rol) ? destino.href : null;
  return { texto, href, whatsapp: clave === "esperando_hoy" ? enlaceWhatsAppPago(caso.telefono, quien) : null };
}
```

`Seccion` ya se importa de `@/lib/auth/permisos` (`:1`) y `DefCola` vive en el mismo archivo.

- [ ] **Step 4: Correrla y verla pasar**

Run: `npx vitest run --project unit tests/unit/hoy-tareas.test.ts`
Expected: PASS, las 4 nuevas y todas las de antes.

Run: `npx tsc --noEmit && npx eslint src/lib/hoy/tareas.ts tests/unit/hoy-tareas.test.ts`
Expected: sin errores.

- [ ] **Step 5: La E2E de «Hoy» (proyecto `admin`)**

En `saskesita/tests/hoy-colas.admin.spec.ts`:
- `import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";` pasa a `import { crearAdmin, crearUsuario, type UsuarioPrueba } from "./helpers/clientes";`;
- inmediatamente antes de `import { credencialesPresentes } from "./helpers/entorno";` va `import { fijarMarcas, sembrarConversacion, sembrarMensaje } from "./helpers/chat";`;
- `import { COLAS, type ClaveCola } from "../src/lib/hoy/tareas";` pasa a `import { COLAS, cuantoLleva, type ClaveCola } from "../src/lib/hoy/tareas";`;
- inmediatamente antes del `});` que cierra `test.describe("E2E · H5: «Hoy» con sus colas y su semáforo (P2/4)", () => {` (el último del archivo) va:

```ts

  // P4·T8 · chat (diseño 11): «Mensajes sin contestar» enseña la conversación más vieja, cuánto lleva y la abre.
  test("«Mensajes sin contestar» dice cuánto lleva la más vieja, la abre y su botón lleva a la bandeja filtrada", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    // El mismo candado que la otra prueba: las dos fechan en 2001 y una no debe ganarle el caso a la otra.
    const soltar: (() => Promise<void>) | undefined = await tomarCandado("hoy-colas-h5");
    let conversacionId: string | null = null;
    try {
      const [{ viejo }] = await consultaPg<{ viejo: Date }>(`select ${VIEJO} as viejo`);
      const clienta = await crearUsuario();
      conversacionId = await sembrarConversacion({ clienteId: clienta.clienteId!, creadaEn: viejo });
      await sembrarMensaje({ conversacionId, autor: "clienta", texto: "¿Tienen la figura en rosa? (e2e H5 chat)", creadoEn: viejo });
      await fijarMarcas(conversacionId, {
        estado: "abierta",
        esperando_desde: viejo,
        tienda_sin_leer_desde: viejo,
        ultimo_mensaje_en: viejo,
        ultimo_autor: "clienta",
      });

      await ir(page, "/panel");
      const tarjeta = tarjetaHoy(page, "Mensajes sin contestar");
      await expect(tarjeta).toHaveCount(1);
      // Más de 48 h esperando: rojo, con su leyenda (el color solo no basta).
      await expect(tarjeta).toHaveAttribute("data-semaforo", "rojo");
      await expect(tarjeta.getByRole("heading", { name: "Mensajes sin contestar" })).toContainText("(urgente)");
      const caso = tarjeta.getByRole("link", { name: `el más viejo lleva ${cuantoLleva(viejo.toISOString())}` });
      await expect(caso).toHaveAttribute("href", `/panel/mensajes/${conversacionId}`);
      await expect(tarjeta.getByRole("link", { name: "Ver: Mensajes sin contestar" })).toHaveAttribute(
        "href",
        COLAS.mensajes_sin_contestar.href,
      );

      // El caso abre la conversación, con el mensaje de la clienta.
      await caso.click();
      await page.waitForURL((u) => u.pathname === `/panel/mensajes/${conversacionId}`);
      await expect(contenido(page).getByRole("log")).toContainText("¿Tienen la figura en rosa? (e2e H5 chat)");

      // «Ver» abre la bandeja en «Sin contestar», con la conversación en la lista.
      await ir(page, "/panel");
      await tarjetaHoy(page, "Mensajes sin contestar").getByRole("link", { name: "Ver: Mensajes sin contestar" }).click();
      await page.waitForURL((u) => u.pathname === "/panel/mensajes" && u.searchParams.get("filtro") === "sin_contestar");
      await expect(contenido(page).getByRole("link", { name: "Sin contestar", exact: true })).toHaveAttribute("aria-current", "page");
      // La que más espera va primero (T5): sale en la primera página.
      await expect(contenido(page).locator(`a[href="/panel/mensajes/${conversacionId}"]`)).toHaveCount(1);
    } finally {
      try {
        // Sale de «Hoy» (y de la bandeja «Sin contestar»); limpiarTodo la borra después.
        if (conversacionId) await fijarMarcas(conversacionId, { esperando_desde: null, tienda_sin_leer_desde: null });
      } finally {
        await soltar?.();
      }
    }
  });
```

- [ ] **Step 6: Correr la E2E**

Run: `npx playwright test -c playwright.fase7a.config.ts --project admin tests/hoy-colas.admin.spec.ts`
Expected: PASS, las dos pruebas del archivo. Si la nueva falla en «Mensajes sin contestar» con `toHaveCount(1)` en 0, falta la tarjeta de P2·T4 (P4-1); si falla en el nombre del caso con `el más viejo: , hace …`, el `textoCaso` de este paso no quedó.

- [ ] **Step 7: Commit**

```bash
git add saskesita/src/lib/hoy/tareas.ts saskesita/tests/unit/hoy-tareas.test.ts saskesita/tests/hoy-colas.admin.spec.ts
git commit -m "$(cat <<'MSG'
feat(chat): el caso de «Mensajes sin contestar» en «Hoy» dice cuánto lleva y abre la conversación

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 9: El texto de «Correos de la tienda»

**Files:**
- Create (test): `saskesita/tests/unit/correos-tienda.test.ts`
- Modify: `saskesita/src/app/panel/configuracion/_componentes/formularios-fase3.tsx`. Ancla: la línea `      descripcion="Reciben los avisos de la tienda: pedido nuevo, comprobante, reembolso por transferir y el resumen diario. El encendido exige al menos un correo y las dos pruebas enviadas."` (`:108`), dentro de `FormCorreosTienda`.

**Interfaces:**
- Consumes: `FormCorreosTienda({ inicial: AvisosConfig; pruebas: Carga<PruebaCorreo> })` (`formularios-fase3.tsx:97`); el arnés `tests/unit/_arnes-react.ts`.
- Produces: la descripción de la tarjeta con «mensajes sin leer» (diseño 9, decisión 19). La lee la dueña en Configuración; ningún otro paso la usa.

El correo «Tienes un mensaje nuevo» ya va a estos correos (P2·T2, `_render_aviso`); este paso solo hace que la tarjeta lo diga. `Tarjeta` no se exporta: la prueba monta `FormCorreosTienda` con el arnés, que no invoca a los hijos, y lee las `props` del elemento raíz, que es la `Tarjeta`.

- [ ] **Step 1: La prueba que falla**

Crear `saskesita/tests/unit/correos-tienda.test.ts`:

```ts
/**
 * P4·T9 · Chat (diseño 9, decisión 19): el aviso «Tienes un mensaje nuevo» llega a «Correos de la tienda». La
 * tarjeta de Configuración dice qué avisos reciben esos correos: ahora también los mensajes sin leer.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (o) => ({ ...(await o<typeof import("react")>()), ...(await import("./_arnes-react")).hooks }));
// Server Actions (importan server-only) y el diálogo del panel: aquí solo importa el texto de la tarjeta.
vi.mock("@/lib/datos/acciones-config", () => ({
  agregarDiaInhabilAction: vi.fn(),
  enviarPruebaCorreoAction: vi.fn(),
  guardarConfigAction: vi.fn(),
  guardarReglasLegalesAction: vi.fn(),
}));
vi.mock("@/app/panel/_componentes/confirmacion", () => ({ pedirConfirmacion: vi.fn(async () => true) }));

import { montar, reiniciar } from "./_arnes-react";
import { FormCorreosTienda } from "@/app/panel/configuracion/_componentes/formularios-fase3";

beforeEach(() => reiniciar());

describe("«Correos de la tienda»", () => {
  it("dice que esos correos reciben los mensajes sin leer, y lo demás que ya decía", () => {
    const arbol = montar(FormCorreosTienda, {
      inicial: { pausado: false, correos_tienda: ["tienda@saskesita.test"] },
      pruebas: { ok: true, filas: [], total: 0 },
    }) as { props: { id: string; titulo: string; descripcion: string } };
    expect(arbol.props).toMatchObject({
      id: "correos",
      titulo: "Correos de la tienda",
      descripcion:
        "Reciben los avisos de la tienda: pedido nuevo, comprobante, reembolso por transferir, mensajes sin leer " +
        "y el resumen diario. El encendido exige al menos un correo y las dos pruebas enviadas.",
    });
  });
});
```

- [ ] **Step 2: Correrla y verla fallar**

Run: `npx vitest run --project unit tests/unit/correos-tienda.test.ts`
Expected: FAIL en `toMatchObject`: `descripcion` dice «…reembolso por transferir y el resumen diario…», sin «mensajes sin leer».

- [ ] **Step 3: El código**

En `saskesita/src/app/panel/configuracion/_componentes/formularios-fase3.tsx`, la línea

```tsx
      descripcion="Reciben los avisos de la tienda: pedido nuevo, comprobante, reembolso por transferir y el resumen diario. El encendido exige al menos un correo y las dos pruebas enviadas."
```

pasa a

```tsx
      descripcion="Reciben los avisos de la tienda: pedido nuevo, comprobante, reembolso por transferir, mensajes sin leer y el resumen diario. El encendido exige al menos un correo y las dos pruebas enviadas."
```

- [ ] **Step 4: Correrla y verla pasar**

Run: `npx vitest run --project unit tests/unit/correos-tienda.test.ts`
Expected: PASS (1 prueba).

Run: `grep -rn "reembolso por transferir y el resumen diario" src tests`
Expected: sin salida (ninguna otra prueba ni pantalla guardaba el texto viejo).

Run: `npx tsc --noEmit && npx eslint src/app/panel/configuracion/_componentes/formularios-fase3.tsx tests/unit/correos-tienda.test.ts`
Expected: sin errores.

- [ ] **Step 5: Commit**

```bash
git add saskesita/src/app/panel/configuracion/_componentes/formularios-fase3.tsx saskesita/tests/unit/correos-tienda.test.ts
git commit -m "$(cat <<'MSG'
feat(chat): «Correos de la tienda» dice que reciben los mensajes sin leer

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 10: E2E del panel

**Files:**
- Create (test): `saskesita/tests/chat-panel.encendido.spec.ts` (P5·T7 agrega su `test(…)` al final de su `test.describe`, D30).
- Modify (test): `saskesita/tests/helpers/chat-e2e.ts`. Ancla: el final del archivo, después de `conversacionDe` (P3·T6). Los `import` que ya trae (`expect`, `Locator`, `Page` y `consultaPg`) bastan: no se tocan.
- Modify (test): `saskesita/tests/chat-clienta.encendido.spec.ts`. Anclas (P3·T7):
  - `import { adjuntar, contestarDesdeLaBase, conversacionDe, escribirYEnviar, seccionMensajes } from "./helpers/chat-e2e";`;
  - `import { asegurarConfig, limpiarTodo } from "./helpers/siembra";` (el último `import`);
  - el `});` que cierra `test.describe("E2E · «Mi cuenta → Mensajes» con la tienda encendida", () => {` (el último del archivo; 5.12, «E2E que crecen en varias partes»).

**Interfaces:**
- Consumes: todo lo de T1 a T9; de P3·T6 y P3·T7, `seccionMensajes`, `adjuntar`, `escribirYEnviar`, `conversacionDe` y, dentro de `chat-clienta.encendido.spec.ts`, `foto(name)` y el arreglo `conversaciones` (los dos del archivo); `imagenDeRuido` (P3·T9, `tests/helpers/imagenes.ts`); `sembrarConversacion` y `borrarFotosChatDePrueba` (P1·T1); `abrirDuena` e `ir` (`tests/helpers/simulacion.ts`); `ESTADO_SESION` y `HAY_SESION_ADMIN` (`tests/helpers/panel-cobro.ts`); `pedidoConToken` y `consultaPg` (`tests/helpers/pedido-confiable.ts`); `crearUsuario` y `crearAdmin` (`tests/helpers/clientes.ts`); `entrarPorPantalla` y `nuevoContexto` (`tests/helpers/acceso.ts`); `axeDePagina` (`tests/helpers/axe.ts`); `esperarRecarga` (`tests/helpers/recarga-panel.ts`); `encenderTienda` y `apagarTienda` (`tests/helpers/encendido.ts`).
- Produces: `mensajesPanel`, `filaBandeja`, `contestarEnPanel`, `adjuntarEnPanel` y `escribeLaClienta` (5.12; P5·T7 los puede usar); `tests/chat-panel.encendido.spec.ts` con un solo `test.describe` principal, que P5·T7 hace crecer (`adelantarAvisosChat` y «abrir antes de 15 min evita el correo»).

Lo que cubre (diseño 15.2-3 y la parte de la dueña de 15.2-1), cada cosa con su `test(…)`:
1. «Escribirle a la clienta» desde el pedido (abre con el pedido marcado) y desde la ficha (la misma conversación); la firma «Saskesita · contestó <nombre>»; «Mensajes de este pedido»; axe de la conversación.
2. La auxiliar contesta con su firma, ve el correo de la clienta y no ve «Ver ficha»; la administradora sí.
3. Un mensaje con solo una foto desde el panel: miniatura por la ruta del panel, visor, la fila de la bandeja dice «Foto», la ruta responde 302 sin caché; axe con el visor abierto.
4. El almacén: sin «Mensajes» en el menú; la bandeja y la conversación lo mandan a `/panel`; la ruta de la foto le da 403.
5. La bandeja: filtros, orden, búsqueda por nombre, correo y número de pedido, el texto de una búsqueda sin resultados y axe.
6. Abrir marca leído (sin contestar); «Marcar como resuelta»; la conversación se reabre cuando la clienta escribe.
7. La tarjeta de «Hoy» de la auxiliar.
8. El contador «Mensajes, N sin leer» es el de la base y baja al abrir una conversación.

La base es compartida: lo que se compara con todo el panel (el contador, la tarjeta de «Hoy») se lee de la base en el mismo intento, dentro de `expect(…).toPass()`. Lo demás se acota con la búsqueda por una marca propia de la corrida.

- [ ] **Step 1: La prueba que falla**

Crear `saskesita/tests/chat-panel.encendido.spec.ts`:

```ts
/**
 * P4·T10 · Diseño 15.2-3 (lo del panel): la dueña y la auxiliar contestan en el panel, con su firma; «Escribirle
 * a la clienta» desde el pedido y desde la ficha; «Mensajes de este pedido»; una foto desde el panel; la bandeja
 * con sus filtros, su orden y su búsqueda; «Marcar como resuelta» y la reapertura; la tarjeta de «Hoy»; el
 * contador del menú; y el almacén sin acceso. Axe en la bandeja y en la conversación (G30). P5·T7 agrega al final
 * de este describe «abrir antes de 15 min evita el correo». Corre con la tienda encendida en la base LOCAL:
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/chat-panel.encendido.spec.ts
 */
import "./helpers/setup-ws";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, nuevoContexto } from "./helpers/acceso";
import { axeDePagina } from "./helpers/axe";
import { borrarFotosChatDePrueba, sembrarConversacion } from "./helpers/chat";
import { adjuntarEnPanel, contestarEnPanel, escribeLaClienta, filaBandeja, mensajesPanel } from "./helpers/chat-e2e";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";
import { imagenDeRuido } from "./helpers/imagenes";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg, pedidoConToken, type PedidoConToken } from "./helpers/pedido-confiable";
import { esperarRecarga } from "./helpers/recarga-panel";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";
import { ir } from "./helpers/simulacion";

test.describe.configure({ mode: "serial" });
// El panel con la sesión de la administradora compartida (sin enrolar factores, R14).
test.use({ storageState: ESTADO_SESION });

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** Una marca de esta corrida, solo letras y dígitos: la búsqueda de la bandeja la encuentra en los nombres. */
const MARCA_BANDEJA = `Zafiro${Date.now().toString(36)}`;
const BUSQUEDA_VACIA = "Ninguna conversación coincide con tu búsqueda.";

const contenido = (page: Page) => page.locator("#contenido");
const menu = (page: Page) => page.getByRole("navigation", { name: "Secciones del panel" });
/** Los renglones de la bandeja, en su orden (las pestañas enlazan a `/panel/mensajes?…`, no a `/panel/mensajes/<id>`). */
const filas = (page: Page) =>
  contenido(page)
    .locator('a[href^="/panel/mensajes/"]')
    .evaluateAll((as) => as.map((a) => a.getAttribute("href")!.slice("/panel/mensajes/".length)));

async function sinViolaciones(page: Page): Promise<void> {
  const axe = await axeDePagina(page, /Panel · Saskesita$/);
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
}

/** El personal que no es la dueña: su propio contexto, su IP y su sesión por la pantalla de entrada. */
async function entrar(browser: Browser, u: UsuarioPrueba): Promise<{ contexto: BrowserContext; page: Page }> {
  const contexto = await nuevoContexto(browser);
  const page = await contexto.newPage();
  await entrarPorPantalla(page, u.email, u.password);
  return { contexto, page };
}

/** El nombre (usuarios_admin.nombre) de quien escribió el último mensaje de la tienda en esa conversación. */
async function quienContesto(conversacionId: string): Promise<{ nombre: string; pedidoId: string | null }> {
  const [f] = await consultaPg<{ nombre: string; pedido_id: string | null }>(
    `select ua.nombre, m.pedido_id
       from public.mensajes m join public.usuarios_admin ua on ua.id = m.personal_id
      where m.conversacion_id = $1 and m.autor = 'tienda'
      order by m.id desc limit 1`,
    [conversacionId],
  );
  expect(f?.nombre, "el mensaje de la tienda guarda quién lo escribió").toBeTruthy();
  return { nombre: f.nombre, pedidoId: f.pedido_id };
}

async function marcas(conversacionId: string) {
  const [c] = await consultaPg<{ estado: string; esperando: boolean; sin_leer: boolean }>(
    `select estado, esperando_desde is not null as esperando, tienda_sin_leer_desde is not null as sin_leer
       from public.conversaciones where id = $1`,
    [conversacionId],
  );
  return c;
}

const conversaciones: string[] = [];
let ana: UsuarioPrueba;
let pedidoAna: PedidoConToken;
let conversacionAna = "";
let auxiliar: UsuarioPrueba;
let almacen: UsuarioPrueba;
let fotoPanel = "";
let conversacionBea = "";
let conversacionCami = "";

test.describe("E2E · el chat en el panel con la tienda encendida", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await asegurarConfig();
    await encenderTienda();
    ana = await crearUsuario();
    pedidoAna = await pedidoConToken({ sb: ana.sb });
    auxiliar = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
  });
  test.afterAll(async () => {
    await apagarTienda();
    // Lo que subió el navegador: limpiarTodo borra las filas, no los archivos.
    const subidas = await consultaPg<{ ruta: string }>(
      "select ruta from public.mensajes_fotos where conversacion_id = any($1::uuid[])",
      [conversaciones],
    );
    await borrarFotosChatDePrueba(subidas.map((f) => f.ruta));
    await limpiarTodo();
  });

  test("1. «Escribirle a la clienta» desde el pedido y desde la ficha abre la misma conversación; la dueña contesta con su firma", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await test.step("desde el pedido: abre la conversación con el pedido marcado", async () => {
      await ir(page, `/panel/pedidos/${pedidoAna.id}`);
      const recuadro = page.getByRole("region", { name: "Mensajes de este pedido" });
      await expect(recuadro.getByText("Todavía no hay mensajes sobre este pedido.")).toBeVisible();
      await recuadro.getByRole("button", { name: "Escribirle a la clienta" }).click();
      await page.waitForURL(new RegExp(`/panel/mensajes/${UUID}\\?pedido=${pedidoAna.id}$`));
      conversacionAna = new URL(page.url()).pathname.slice("/panel/mensajes/".length);
      conversaciones.push(conversacionAna);
      const [c] = await consultaPg<{ cliente_id: string | null; pedido_id: string | null }>(
        "select cliente_id, pedido_id from public.conversaciones where id = $1",
        [conversacionAna],
      );
      // Un pedido de cuenta abre la conversación de la cuenta (diseño 5.5).
      expect(c).toEqual({ cliente_id: ana.clienteId, pedido_id: null });
      await expect(contenido(page).getByRole("combobox", { name: "Sobre el pedido" })).toHaveValue(pedidoAna.id);
      await expect(mensajesPanel(page)).toBeVisible();
    });

    await test.step("contesta: su mensaje sale firmado «Saskesita · contestó <su nombre>» y marcado con el pedido", async () => {
      await contestarEnPanel(page, "¡Hola! Ya vimos tu pedido, sale mañana. (e2e P4)");
      const { nombre, pedidoId } = await quienContesto(conversacionAna);
      expect(pedidoId).toBe(pedidoAna.id);
      await expect(mensajesPanel(page).getByText(`Saskesita · contestó ${nombre}`)).toBeVisible();
      await expect(mensajesPanel(page).getByRole("link", { name: `Sobre el pedido ${pedidoAna.numero}` })).toHaveAttribute(
        "href",
        `/panel/pedidos/${pedidoAna.id}`,
      );
      await sinViolaciones(page);
    });

    await test.step("«Mensajes de este pedido» enseña el mensaje y abre la conversación", async () => {
      await ir(page, `/panel/pedidos/${pedidoAna.id}`);
      const recuadro = page.getByRole("region", { name: "Mensajes de este pedido" });
      const { nombre } = await quienContesto(conversacionAna);
      await expect(recuadro.getByText("¡Hola! Ya vimos tu pedido, sale mañana. (e2e P4)")).toBeVisible();
      await expect(recuadro.getByText(new RegExp(`^Saskesita · contestó ${nombre} · `))).toBeVisible();
      await expect(recuadro.getByRole("link", { name: "Abrir la conversación" })).toHaveAttribute(
        "href",
        `/panel/mensajes/${conversacionAna}?pedido=${pedidoAna.id}`,
      );
    });

    await test.step("desde la ficha: la misma conversación, sin pedido marcado", async () => {
      await ir(page, `/panel/clientes/${ana.clienteId}`);
      await contenido(page).getByRole("button", { name: "Escribirle a la clienta" }).click();
      await page.waitForURL((u) => u.pathname === `/panel/mensajes/${conversacionAna}` && u.search === "");
      const [{ n }] = await consultaPg<{ n: number }>(
        "select count(*)::int as n from public.conversaciones where cliente_id = $1",
        [ana.clienteId],
      );
      expect(n, "una cuenta tiene una sola conversación").toBe(1);
    });
  });

  test("2. La auxiliar contesta con su firma y no ve «Ver ficha»; la dueña sí", async ({ browser, page }) => {
    test.setTimeout(120_000);
    const aux = await entrar(browser, auxiliar);
    try {
      await ir(aux.page, `/panel/mensajes/${conversacionAna}`);
      // Diseño 5.4: la auxiliar ve nombre, correo y teléfono; la ficha es solo de la administradora.
      await expect(contenido(aux.page).getByText(ana.email)).toBeVisible();
      await expect(contenido(aux.page).getByRole("link", { name: "Ver ficha" })).toHaveCount(0);
      await contestarEnPanel(aux.page, "Te escribe la auxiliar: ya va en camino. (e2e P4)");
      await expect(mensajesPanel(aux.page).getByText(`Saskesita · contestó QA Admin ${auxiliar.userId.slice(0, 6)}`)).toBeVisible();
      expect((await quienContesto(conversacionAna)).nombre).toBe(`QA Admin ${auxiliar.userId.slice(0, 6)}`);
    } finally {
      await aux.contexto.close();
    }

    await ir(page, `/panel/mensajes/${conversacionAna}`);
    await expect(contenido(page).getByRole("link", { name: "Ver ficha" })).toHaveAttribute(
      "href",
      `/panel/clientes/${ana.clienteId}`,
    );
    await expect(mensajesPanel(page).getByText(`Saskesita · contestó QA Admin ${auxiliar.userId.slice(0, 6)}`)).toBeVisible();
  });

  test("3. La dueña manda solo una foto: se ve por la ruta del panel, abre en grande y la bandeja dice «Foto»", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await ir(page, `/panel/mensajes/${conversacionAna}`);
    const jpeg = await imagenDeRuido(page, 1600, 1200, "image/jpeg", 0.9);
    await adjuntarEnPanel(page, [{ name: "guia.jpg", mimeType: "image/jpeg", buffer: jpeg }]);
    await contenido(page).getByRole("button", { name: "Enviar", exact: true }).click();
    await expect(contenido(page).getByText("Lista", { exact: true })).toHaveCount(0, { timeout: 15_000 });

    const miniatura = mensajesPanel(page).getByRole("img", { name: "Foto 1 de 1" });
    await expect(miniatura).toHaveAttribute("src", new RegExp(`^/panel/mensajes/foto/${UUID}$`));
    await expect
      .poll(() => miniatura.evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 15_000 })
      .toBeGreaterThan(0);

    const [f] = await consultaPg<{ id: string; mime: string; subida_por: string; texto: string; autor: string }>(
      `select f.id, f.mime, f.subida_por, m.texto, m.autor
         from public.mensajes_fotos f join public.mensajes m on m.id = f.mensaje_id
        where f.conversacion_id = $1`,
      [conversacionAna],
    );
    expect(f).toMatchObject({ mime: "image/jpeg", subida_por: "tienda", texto: "", autor: "tienda" });
    fotoPanel = f.id;

    // La ruta del panel firma con la sesión: 302 a la URL firmada, sin caché (diseño 8).
    const r = await page.request.get(`/panel/mensajes/foto/${fotoPanel}`, { maxRedirects: 0 });
    expect(r.status()).toBe(302);
    expect(r.headers()["cache-control"]).toBe("no-store");
    expect(r.headers().location).toContain("/storage/v1/object/sign/mensajes/");

    await mensajesPanel(page).getByRole("button", { name: "Foto 1 de 1" }).click();
    const visor = page.getByRole("dialog", { name: "Foto del mensaje" });
    await expect(visor).toBeVisible();
    await expect
      .poll(() => visor.getByRole("img").evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 15_000 })
      .toBeGreaterThan(0);
    await sinViolaciones(page);
    await page.keyboard.press("Escape");
    await expect(visor).toBeHidden();

    // Por su correo: en «Todas» van primero las que esperan, y la base compartida puede tener más de 25.
    await ir(page, `/panel/mensajes?q=${encodeURIComponent(ana.email)}`);
    const fila = filaBandeja(page, conversacionAna);
    await expect(fila).toHaveCount(1);
    await expect(fila).toContainText("Foto");
  });

  test("4. El almacén no tiene «Mensajes»: ni en el menú, ni la bandeja, ni la conversación, ni la foto", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const alm = await entrar(browser, almacen);
    try {
      await ir(alm.page, "/panel");
      await expect(menu(alm.page).getByRole("link", { name: /^Mensajes/ })).toHaveCount(0);
      await alm.page.goto("/panel/mensajes");
      await alm.page.waitForURL((u) => u.pathname === "/panel");
      await alm.page.goto(`/panel/mensajes/${conversacionAna}`);
      await alm.page.waitForURL((u) => u.pathname === "/panel");
      const r = await alm.page.request.get(`/panel/mensajes/foto/${fotoPanel}`, { maxRedirects: 0 });
      expect(r.status()).toBe(403);
      expect(r.headers()["cache-control"]).toBe("no-store");
    } finally {
      await alm.contexto.close();
    }
  });

  test("5. La bandeja: filtros, orden, búsqueda por nombre, correo y número de pedido, y axe", async ({ page }) => {
    test.setTimeout(150_000);
    const bea = await crearUsuario();
    const cami = await crearUsuario();
    await consultaPg("update public.clientes set nombre = $2 where id = $1", [bea.clienteId, `Bea ${MARCA_BANDEJA}`]);
    await consultaPg("update public.clientes set nombre = $2 where id = $1", [cami.clienteId, `Cami ${MARCA_BANDEJA}`]);
    const pedidoCami = await pedidoConToken({ sb: cami.sb });
    conversacionCami = await sembrarConversacion({ clienteId: cami.clienteId! });
    conversacionBea = await sembrarConversacion({ clienteId: bea.clienteId! });
    conversaciones.push(conversacionCami, conversacionBea);
    // Cami escribe primero: es la que más espera.
    await escribeLaClienta({ conversacionId: conversacionCami, texto: "¿Ya salió mi paquete? (e2e P4)", pedidoId: pedidoCami.id });
    await escribeLaClienta({ conversacionId: conversacionBea, texto: "¿Les van a llegar más peluches? (e2e P4)" });

    await test.step("la búsqueda desde el formulario conserva el filtro; «Sin contestar», de la que más espera a la que menos", async () => {
      await ir(page, "/panel/mensajes?filtro=sin_contestar");
      await contenido(page).getByRole("searchbox", { name: "Buscar por nombre, correo o número de pedido" }).fill(MARCA_BANDEJA);
      await contenido(page).getByRole("button", { name: "Buscar", exact: true }).click();
      await page.waitForURL(
        (u) => u.searchParams.get("filtro") === "sin_contestar" && u.searchParams.get("q") === MARCA_BANDEJA,
      );
      expect(await filas(page)).toEqual([conversacionCami, conversacionBea]);
      await expect(contenido(page).getByRole("link", { name: "Sin contestar", exact: true })).toHaveAttribute("aria-current", "page");
      const deBea = filaBandeja(page, conversacionBea);
      await expect(deBea).toContainText(`Bea ${MARCA_BANDEJA}`);
      await expect(deBea).toContainText("¿Les van a llegar más peluches? (e2e P4)");
      await expect(deBea).toContainText(/espera hace \d+ min/);
      await expect(deBea).toContainText("sin leer");
      await expect(filaBandeja(page, conversacionCami)).toContainText(pedidoCami.numero);
      await sinViolaciones(page);
    });

    await test.step("«Todas» pone primero las que esperan; «Resueltas» no tiene ninguna de las dos", async () => {
      await ir(page, `/panel/mensajes?q=${MARCA_BANDEJA}`);
      expect(await filas(page)).toEqual([conversacionCami, conversacionBea]);
      await expect(contenido(page).getByRole("link", { name: "Todas", exact: true })).toHaveAttribute("aria-current", "page");
      await ir(page, `/panel/mensajes?filtro=resueltas&q=${MARCA_BANDEJA}`);
      expect(await filas(page)).toEqual([]);
      await expect(contenido(page).getByText(BUSQUEDA_VACIA)).toBeVisible();
    });

    await test.step("por correo, por número de pedido y sin resultados", async () => {
      await ir(page, `/panel/mensajes?q=${encodeURIComponent(bea.email)}`);
      expect(await filas(page)).toEqual([conversacionBea]);
      await ir(page, `/panel/mensajes?q=${encodeURIComponent(pedidoCami.numero)}`);
      expect(await filas(page)).toEqual([conversacionCami]);
      // El de Ana también se encuentra por su número: la conversación de la cuenta dueña del pedido.
      await ir(page, `/panel/mensajes?q=${encodeURIComponent(pedidoAna.numero)}`);
      expect(await filas(page)).toEqual([conversacionAna]);
      await ir(page, `/panel/mensajes?q=${MARCA_BANDEJA}nadie`);
      expect(await filas(page)).toEqual([]);
      await expect(contenido(page).getByText(BUSQUEDA_VACIA)).toBeVisible();
    });
  });

  test("6. Abrir la marca leída sin contestarla; «Marcar como resuelta»; la clienta escribe y se reabre", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await ir(page, `/panel/mensajes/${conversacionBea}`);
    await expect(mensajesPanel(page).getByText("¿Les van a llegar más peluches? (e2e P4)")).toBeVisible();
    // La marca la pone Conversacion cuando ya está a la vista (P4-4), no la lectura del servidor.
    await expect.poll(async () => (await marcas(conversacionBea)).sin_leer, { timeout: 15_000 }).toBe(false);
    expect((await marcas(conversacionBea)).esperando, "leer no es contestar").toBe(true);

    await esperarRecarga(page, () => contenido(page).getByRole("button", { name: "Marcar como resuelta" }).click());
    await expect(contenido(page).getByText(/^Resuelta el \d{2}\/\d{2} a las \d{2}:\d{2} por .+$/)).toBeVisible();
    await expect(contenido(page).getByRole("button", { name: "Marcar como resuelta" })).toHaveCount(0);
    expect((await marcas(conversacionBea)).estado).toBe("resuelta");
    await ir(page, `/panel/mensajes?filtro=resueltas&q=${MARCA_BANDEJA}`);
    expect(await filas(page)).toEqual([conversacionBea]);

    await escribeLaClienta({ conversacionId: conversacionBea, texto: "Otra pregunta: ¿envían a Mérida? (e2e P4)" });
    expect(await marcas(conversacionBea)).toMatchObject({ estado: "abierta", esperando: true, sin_leer: true });
    await ir(page, `/panel/mensajes/${conversacionBea}`);
    await expect(mensajesPanel(page).getByText("Otra pregunta: ¿envían a Mérida? (e2e P4)")).toBeVisible();
    await expect(contenido(page).getByRole("button", { name: "Marcar como resuelta" })).toBeVisible();
    await expect(contenido(page).getByText(/^Resuelta el /)).toHaveCount(0);
  });

  test("7. La auxiliar ve «Mensajes sin contestar» en «Hoy», con el caso más viejo y su botón", async ({ browser }) => {
    test.setTimeout(90_000);
    const aux = await entrar(browser, auxiliar);
    try {
      await expect(async () => {
        const [d] = await consultaPg<{ n: number; id: string }>(
          `select count(*)::int as n, (array_agg(id order by esperando_desde, id))[1]::text as id
             from public.conversaciones where esperando_desde is not null`,
        );
        expect(d.n, "Cami y Bea siguen sin contestar").toBeGreaterThanOrEqual(2);
        await ir(aux.page, "/panel");
        const tarjeta = aux.page
          .getByRole("list", { name: "Tareas de hoy" })
          .getByRole("listitem")
          .filter({ has: aux.page.getByRole("heading", { name: "Mensajes sin contestar" }) });
        await expect(tarjeta).toContainText(`${d.n} pendientes`, { timeout: 3_000 });
        await expect(tarjeta).toContainText(`${d.n} sin contestar`);
        await expect(tarjeta.getByRole("link", { name: /^el más viejo lleva / })).toHaveAttribute(
          "href",
          `/panel/mensajes/${d.id}`,
        );
        await expect(tarjeta.getByRole("link", { name: "Ver: Mensajes sin contestar" })).toHaveAttribute(
          "href",
          "/panel/mensajes?filtro=sin_contestar",
        );
      }).toPass({ timeout: 45_000 });
    } finally {
      await aux.contexto.close();
    }
  });

  test("8. El contador «Mensajes, N sin leer» es el de la base y baja al abrir una conversación", async ({ page }) => {
    test.setTimeout(90_000);
    const sinLeer = async () =>
      (
        await consultaPg<{ n: number }>(
          "select count(*)::int as n from public.conversaciones where tienda_sin_leer_desde is not null",
        )
      )[0].n;
    const nombre = (n: number) => (n > 0 ? `Mensajes, ${n} sin leer` : "Mensajes");

    let antes = 0;
    await expect(async () => {
      antes = await sinLeer();
      expect(antes, "Cami sigue sin leer").toBeGreaterThan(0);
      await ir(page, "/panel");
      await expect(menu(page).getByRole("link", { name: nombre(antes), exact: true })).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 45_000 });

    await ir(page, `/panel/mensajes/${conversacionCami}`);
    await expect.poll(async () => (await marcas(conversacionCami)).sin_leer, { timeout: 15_000 }).toBe(false);
    await expect(async () => {
      const ahora = await sinLeer();
      expect(ahora).toBeLessThan(antes);
      await ir(page, "/panel");
      await expect(menu(page).getByRole("link", { name: nombre(ahora), exact: true })).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 45_000 });
  });
});
```

- [ ] **Step 2: Correrla y verla fallar**

Run: `npx supabase status && PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/chat-panel.encendido.spec.ts`
Expected: FAIL en la prueba 1, al final de su primer paso («desde el pedido…»): `mensajesPanel is not a function`. Los cinco ayudantes todavía no existen en `tests/helpers/chat-e2e.ts` y Playwright compila las specs a CommonJS (`package.json` no tiene `"type"`), así que el `import` da `undefined` en vez de tronar al cargar. Lo de antes en ese paso (el recuadro, el botón, la URL, la fila de la base y «Sobre el pedido») ya pasa: el panel es de T1 a T7. `tsc` también fallaría: el módulo no exporta esos nombres. Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`).

- [ ] **Step 3: Los ayudantes**

Al final de `saskesita/tests/helpers/chat-e2e.ts`:

```ts

// P4·T10
const contenidoPanel = (page: Page) => page.locator("#contenido");

/** La lista de mensajes (role="log") dentro de #contenido. */
export function mensajesPanel(page: Page): Locator {
  return contenidoPanel(page).getByRole("log");
}

/** El renglón de la bandeja que enlaza a esa conversación. */
export function filaBandeja(page: Page, conversacionId: string): Locator {
  return contenidoPanel(page).locator(`a[href="/panel/mensajes/${conversacionId}"]`);
}

/** Escribe en «Tu mensaje» (dentro de #contenido), pulsa «Enviar» y espera el mensaje en la lista. */
export async function contestarEnPanel(page: Page, texto: string): Promise<void> {
  const caja = contenidoPanel(page).getByRole("textbox", { name: "Tu mensaje" });
  await caja.fill(texto);
  await contenidoPanel(page).getByRole("button", { name: "Enviar", exact: true }).click();
  await expect(caja).toHaveValue("", { timeout: 15_000 });
  await expect(mensajesPanel(page).getByText(texto)).toBeVisible();
}

/** Agrega fotos con el input de «Agregar fotos» (dentro de #contenido) y espera a que «Enviar» se habilite. */
export async function adjuntarEnPanel(
  page: Page,
  archivos: { name: string; mimeType: string; buffer: Buffer }[],
): Promise<void> {
  await contenidoPanel(page).locator('input[type="file"]').setInputFiles(archivos);
  await expect(contenidoPanel(page).getByText("Subiendo…")).toHaveCount(0, { timeout: 30_000 });
  await expect(contenidoPanel(page).getByRole("button", { name: "Enviar", exact: true })).toBeEnabled();
}

/** _chat_registrar_mensaje como postgres, del lado de la clienta: el mismo efecto que escribir en la tienda web. */
export async function escribeLaClienta(o: {
  conversacionId: string;
  texto: string;
  pedidoId?: string | null;
}): Promise<number> {
  const [f] = await consultaPg<{ r: { ok: boolean; mensaje_id?: number; error?: string } }>(
    "select public._chat_registrar_mensaje($1::uuid, 'clienta', null, null, $2::uuid, $3, '{}'::uuid[], 0) as r",
    [o.conversacionId, o.pedidoId ?? null, o.texto],
  );
  if (!f.r.ok) throw new Error(`escribeLaClienta: ${f.r.error}`);
  return Number(f.r.mensaje_id);
}
```

- [ ] **Step 4: Correrla y verla pasar**

Run: `npx supabase status && PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/chat-panel.encendido.spec.ts`
Expected: PASS, las 8 pruebas. Si la 4 falla en `waitForURL` con `/panel/mensajes`, `requiereRol` no está en las páginas de T5 o T6; si falla en el 403, la ruta de T3 no llama a `esPersonal`. Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`).

- [ ] **Step 5: La parte de la dueña en «Mi cuenta → Mensajes» (15.2-1)**

En `saskesita/tests/chat-clienta.encendido.spec.ts`:
- `import { adjuntar, contestarDesdeLaBase, conversacionDe, escribirYEnviar, seccionMensajes } from "./helpers/chat-e2e";` pasa a:
  ```ts
  import {
    adjuntar,
    contestarDesdeLaBase,
    contestarEnPanel,
    conversacionDe,
    escribirYEnviar,
    filaBandeja,
    mensajesPanel,
    seccionMensajes,
  } from "./helpers/chat-e2e";
  ```
- inmediatamente después de `import { asegurarConfig, limpiarTodo } from "./helpers/siembra";` (el último `import` del archivo; P4-2) van:
  ```ts
  import { HAY_SESION_ADMIN } from "./helpers/panel-cobro";
  import { abrirDuena, ir } from "./helpers/simulacion";
  ```
- inmediatamente antes del `});` que cierra `test.describe("E2E · «Mi cuenta → Mensajes» con la tienda encendida", () => {` va:

```ts

  // P4·T10 · 15.2-1, la parte de la dueña: ve el contador y «Sobre el pedido», contesta desde el panel y Ana lo
  // lee en menos de 15 s sin recargar, firmado «Saskesita» (nunca el nombre de quien contestó).
  test("la dueña ve el mensaje de Ana en el panel, con su pedido y su foto, contesta, y Ana lo lee sin recargar (15.2-1)", async ({
    browser,
  }) => {
    test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");
    test.setTimeout(180_000);
    const ana = await crearUsuario();
    const p = await pedidoConToken({ sb: ana.sb });
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    const duena = await abrirDuena(browser);
    try {
      await entrarPorPantalla(page, ana.email, ana.password);
      const seccion = seccionMensajes(page);
      const registro = seccion.getByRole("log");

      await page.goto(`/cuenta/mensajes?pedido=${encodeURIComponent(p.numero)}`);
      await adjuntar(page, [foto("caja.png")]);
      await expect(seccion.getByText("Lista", { exact: true })).toBeVisible();
      await escribirYEnviar(page, "La caja llegó golpeada, ¿qué hago? (e2e P4)");
      const conversacionId = await conversacionDe({ clienteId: ana.clienteId! });
      expect(conversacionId, "la conversación es de la cuenta").not.toBeNull();
      conversaciones.push(conversacionId!);

      await test.step("el menú del panel cuenta las conversaciones sin leer", async () => {
        await expect(async () => {
          const [{ n }] = await consultaPg<{ n: number }>(
            "select count(*)::int as n from public.conversaciones where tienda_sin_leer_desde is not null",
          );
          expect(n).toBeGreaterThan(0);
          await ir(duena.page, "/panel");
          await expect(
            duena.page
              .getByRole("navigation", { name: "Secciones del panel" })
              .getByRole("link", { name: `Mensajes, ${n} sin leer`, exact: true }),
          ).toBeVisible({ timeout: 3_000 });
        }).toPass({ timeout: 45_000 });
      });

      await test.step("en la bandeja y en la conversación: el texto, «Sobre el pedido» y la foto", async () => {
        // Por su correo: la base compartida puede tener más de 25 esperando antes que ella.
        await ir(duena.page, `/panel/mensajes?q=${encodeURIComponent(ana.email)}`);
        await filaBandeja(duena.page, conversacionId!).click();
        await duena.page.waitForURL((u) => u.pathname === `/panel/mensajes/${conversacionId}`);
        const lista = mensajesPanel(duena.page);
        await expect(lista.getByText("La caja llegó golpeada, ¿qué hago? (e2e P4)")).toBeVisible();
        await expect(lista.getByRole("link", { name: `Sobre el pedido ${p.numero}` })).toHaveAttribute(
          "href",
          `/panel/pedidos/${p.id}`,
        );
        const miniatura = lista.getByRole("img", { name: "Foto 1 de 1" });
        await expect(miniatura).toHaveAttribute("src", /^\/panel\/mensajes\/foto\/[0-9a-f-]{36}$/);
        await expect
          .poll(() => miniatura.evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 15_000 })
          .toBeGreaterThan(0);
      });

      await test.step("la dueña contesta y Ana lo lee en menos de 15 s, sin recargar, firmado «Saskesita»", async () => {
        await page.evaluate(() => {
          (window as Window & { sinRecargar?: boolean }).sinRecargar = true;
        });
        await contestarEnPanel(duena.page, "Lo sentimos mucho. Mándanos una foto de la caja por fuera. (e2e P4)");
        await expect(registro.getByText("Lo sentimos mucho. Mándanos una foto de la caja por fuera. (e2e P4)")).toBeVisible({
          timeout: 15_000,
        });
        await expect(registro.getByText("Saskesita", { exact: true }).last()).toBeVisible();
        expect(await page.evaluate(() => (window as Window & { sinRecargar?: boolean }).sinRecargar)).toBe(true);
        // Lo del panel no llega a la tienda web (P4-3): ni «contestó» ni el nombre de quien contestó.
        const [{ nombre }] = await consultaPg<{ nombre: string }>(
          `select ua.nombre from public.mensajes m join public.usuarios_admin ua on ua.id = m.personal_id
            where m.conversacion_id = $1 and m.autor = 'tienda' order by m.id desc limit 1`,
          [conversacionId],
        );
        await expect(seccion.getByText(/contestó/)).toHaveCount(0);
        expect(await page.content()).not.toContain(nombre);
      });
    } finally {
      await duena.contexto.close();
      await contexto.close();
    }
  });
```

Los demás nombres que usa (`crearUsuario`, `pedidoConToken`, `nuevoContexto`, `entrarPorPantalla`, `consultaPg`, `foto` y `conversaciones`) ya los importa o los declara el archivo (P3·T7).

- [ ] **Step 6: Correr las dos E2E**

Run: `npx supabase status && PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/chat-clienta.encendido.spec.ts tests/chat-panel.encendido.spec.ts`
Expected: PASS: la prueba de P3·T7 y la nueva en `chat-clienta`, y las 8 de `chat-panel`. Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`).

Run: `npx tsc --noEmit && npx eslint tests/helpers/chat-e2e.ts tests/chat-panel.encendido.spec.ts tests/chat-clienta.encendido.spec.ts`
Expected: sin errores.

- [ ] **Step 7: Commit**

```bash
git add saskesita/tests/helpers/chat-e2e.ts saskesita/tests/chat-panel.encendido.spec.ts saskesita/tests/chat-clienta.encendido.spec.ts
git commit -m "$(cat <<'MSG'
test(chat): E2E del panel (15.2-3) y la parte de la dueña de 15.2-1

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

### Task 11: Cierre de la Parte 4 (G15)

**Files:**
- Ninguno nuevo. Solo cambia algo si la regresión encuentra un fallo; el arreglo va en el archivo de la tarea que lo causó, con su prueba.

**Interfaces:**
- Consumes: todo lo de T1 a T10.
- Produces: la Parte 4 en verde sobre una base recién hecha, lista para P5 (`adelantarAvisosChat` y «abrir antes de 15 min evita el correo» en `chat-panel.encendido.spec.ts`) y P6 (`mensajesPedido` y `config` en el `Promise.all` del pedido, D41; el doble de `acciones-chat-panel` en `panel-vistas.test.ts`).

- [ ] **Step 1: La base desde cero y la sesión de las pruebas**

Run: `npx supabase status`
Expected: API en 54331 y base en 54332 (G8). Si no, se detiene aquí.

Run: `npx supabase db reset && node scripts/sembrar-qa.mjs && npx playwright test -c playwright.fase7a.config.ts --project setup`
Expected: la 0053 se aplica sin error; la siembra termina; `setup` en verde.

- [ ] **Step 2: Tipos, estilo y la regresión de Vitest**

Run: `npx tsc --noEmit && npm run lint`
Expected: sin errores.

Run: `npm run test:ci`
Expected: PASS. Entre ellas, las de esta parte: `menu-panel`, `panel-layout-alertas`, `caja-busqueda-panel`, `chat-vista` (y las cuatro de P3 con el doble de T4), `chat-bandeja`, `panel-vistas`, `panel-ficha-clienta`, `hoy-tareas`, `correos-tienda` y `contraste-panel` (unit); `acciones-chat-panel` y `chat-foto-ruta` (contract).

Run: `npm run test:db`
Expected: PASS. Esta parte no agrega pruebas de base: `tareas-hoy`, `tareas-hoy-colas` y `tareas-hoy-rendimiento` (P2·T4) siguen en verde con el `textoCaso` nuevo, que no toca la base.

- [ ] **Step 3: Las E2E de la parte**

Run: `NEXT_PUBLIC_SITE_URL=http://localhost:3100 npm run build`
Expected: el build termina sin errores (G11: después se corre con `PW_YA_CONSTRUIDO=1`).

Run: `PW_YA_CONSTRUIDO=1 PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/chat-panel.encendido.spec.ts tests/chat-clienta.encendido.spec.ts tests/chat-invitada.encendido.spec.ts`
Expected: PASS: las 8 de `chat-panel`, las de `chat-clienta` (la de P3·T7 y la de T10) y las 2 de `chat-invitada` (P3·T6; T4 cambió `canal.ts`, que usa su `Conversacion`). Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`).

Run: `PW_YA_CONSTRUIDO=1 PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project encendido-movil --workers 1 tests/chat-movil.encendido-movil.spec.ts`
Expected: PASS (P3·T9: el chat desde un iPhone, con el `canal.ts` de T4 y el `chat-e2e.ts` de T10). Ninguna saltada: si alguna sale «skipped», a la orden le falta una de las tres variables (`PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY=`).

Run: `PW_YA_CONSTRUIDO=1 npx playwright test -c playwright.fase7a.config.ts --project admin --workers 1 tests/hoy-colas.admin.spec.ts`
Expected: PASS, las dos pruebas (tienda apagada).

Run: `PW_YA_CONSTRUIDO=1 npx playwright test -c playwright.fase7a.config.ts --project dinero --workers 1 tests/acceso-personal.dinero.spec.ts`
Expected: PASS (el menú de la auxiliar con «Mensajes»).

Run: `npx supabase status && psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select public.version_esquema()"`
Expected: `36` (G6). Las specs encendidas apagan la tienda en su `afterAll` (`apagarTienda()`).

Run: `psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select (select count(*) from public.conversaciones c join public.clientes cl on cl.id = c.cliente_id where cl.email like 'qa0%') + (select count(*) from storage.objects where bucket_id = 'mensajes')"`
Expected: `0`: `limpiarTodo` borró las conversaciones de prueba (sus correos empiezan con la `MARCA` de `tests/helpers/entorno.ts`, `qa0…`) y `borrarFotosChatDePrueba` sus archivos. Si sale otro número, una spec no limpió: se corrige en su `afterAll`, no a mano.

- [ ] **Step 4: Nada a medias**

Run: `git status --short`
Expected: limpio. Si la regresión obligó a un arreglo, sus archivos salen aquí.

Run: `git grep -nE "TBD|TODO|FIXME" -- src/lib/datos/acciones-chat-panel.ts src/lib/chat/bandeja.ts src/app/panel/mensajes src/app/panel/_componentes/escribirle-clienta.tsx "src/app/panel/pedidos/[id]/_componentes/mensajes-pedido.tsx" tests/chat-panel.encendido.spec.ts`
Expected: nada.

- [ ] **Step 5: Commit (solo si algo cambió)**

Si el paso 4 mostró archivos, se agregan uno por uno y:

```bash
git add <cada archivo que salió en git status, con su ruta>
git commit -m "$(cat <<'MSG'
test(chat): cierre de la parte 4 en verde

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
MSG
)"
```

Si no cambió nada, no hay commit (G15).

---

## Textos nuevos para el abogado

Ninguno. Todo lo que escribe esta parte se ve solo en el panel (P4-3): la clienta nunca lo lee. Los correos que salen cuando la tienda escribe o contesta («Saskesita te contestó», «Saskesita te escribió») son de P5 y van en su lista.

Para que quede registro, los textos nuevos del panel que el diseño no fija y este plan decide:
- bandeja: «Ninguna conversación coincide con tu búsqueda.», «No hay conversaciones resueltas.», «No se pudieron leer los mensajes. Recarga la página.» y la etiqueta «Buscar por nombre, correo o número de pedido» (esta sí es del diseño 5.3);
- conversación: «← Volver a Mensajes», «Clienta», «Sus pedidos», «No tiene pedidos.», «Con cuenta»;
- «Mensajes de este pedido»: «Todavía no hay mensajes sobre este pedido.», «No se pudieron leer los mensajes de este pedido.» y «La clienta»;
- «Correos de la tienda»: la descripción con «mensajes sin leer» (esta es del diseño 9).

## Autorrevisión

Hecha con la lista de writing-plans: cobertura del diseño, sin marcadores pendientes, nombres y firmas iguales en todas las tareas, y cada tarea con su prueba que falla primero.

**Cobertura (lo que pide el diseño → dónde):**

| Lo que pide el diseño | Dónde |
|---|---|
| 5.1 Quién ve qué: administradora y auxiliar sí; almacén no (menú, bandeja, conversación, funciones) | T1 (menú por rol), T2 (`esPersonal` antes de todo), T3 (403), T5 y T6 (`requiereRol`), T10 prueba 4 |
| 5.1 La auxiliar ve nombre, correo y teléfono; «Ver ficha» solo para la administradora | T6 (columna «Clienta» y `personal.rol === "administradora"`), T10 prueba 2 |
| 5.2 «Mensajes» en «Ventas» después de «Comprobantes», con `contador: "sinLeer"` y la leyenda «sin leer» | T1 (`menu.ts`, `menu-panel.test.ts`) |
| 5.2 El layout cuenta `tienda_sin_leer_desde` no vacío con la sesión y `head: true`, para administradora y auxiliar | T1 (`contarSinLeer`, `panel-layout-alertas.test.ts`), T10 prueba 8 y la de `chat-clienta` |
| 5.2 En el celular, «Mensajes» en «Más» | T1 (`BARRA` no cambia; `menu-panel.test.ts`, «Más» de la auxiliar) |
| 5.3 Bandeja: pestañas, orden, búsqueda normalizada y por número, renglón (nombre, «· invitada», pedido, extracto, «Foto»/«N fotos» con ícono `aria-hidden`, «espera hace…», negritas sin leer), 25 por página, textos vacíos | T5 (página y `bandeja.ts`; el orden y la búsqueda los da `bandeja_mensajes_panel`, P1·T4), T10 prueba 5 |
| 5.4 Firmas «Saskesita · contestó Luz» y el nombre de la clienta | T4 (`vistaDePanel`), T10 pruebas 1 y 2 |
| 5.4 «Sobre el pedido …» enlaza a `/panel/pedidos/<id>` | T4 (`pedido.href`), T10 prueba 1 y la de `chat-clienta` |
| 5.4 Las fotos se agrandan | T3 (ruta), T4 (`urlFoto`), T10 prueba 3 (visor) |
| 5.4 Al lado: datos, «Con cuenta»/«Invitada», sus pedidos con enlace, «Ver ficha» | T6 |
| 5.4 La caja: «Sobre el pedido» con `?pedido=` por omisión (solo uno de sus pedidos) | T6 (`pedidoInicial`), T10 prueba 1 |
| 5.4 Con la tienda apagada, sin caja y con su aviso; «Marcar como resuelta» sí | T6 (`apagada={!config.pedidoConfiableActivo}`; el aviso lo pinta `Conversacion`, P3·T5) |
| 5.4 «Marcar como resuelta», «Resuelta el 24/12 a las 10:15 por Luz» y la reapertura | T6 (`Resolver`, `textoResuelta`), T10 prueba 6 |
| 5.4 Cada 10 s, como la de la clienta | T4 (`canalPanel` para `Conversacion`, P3·T5) |
| 5.4 Al abrirla queda leída, por una acción cuando ya está a la vista | T2 (`leerConversacionPanel` no marca; `marcarLeidaPanelAction`), T4 (`marcarLeida`), P4-4, T10 pruebas 6 y 8 |
| 5.4 Sin editar ni borrar | T2: las siete acciones no incluyen ninguna que edite o borre |
| 5.5 «Mensajes de este pedido»: 5 más recientes, «Foto»/«2 fotos», «Abrir la conversación» y «Escribirle a la clienta» | T2 (`mensajesDePedidoPanel`), T7, T10 prueba 1 |
| 5.5 «Escribirle a la clienta» en la ficha | T7, T10 prueba 1 |
| 5.5 Reutiliza la conversación o la crea; lleva a `/panel/mensajes/<id>?pedido=<pedido_id>` (D17: sin redirigir) | T2 (`abrirConversacionAction`), T7 (`destinoConversacion`), T10 prueba 1 |
| 5.5 Con la tienda apagada estos botones no salen | T7 (`encendida`, `config.pedidoConfiableActivo`) |
| 7.4 Acciones y lecturas del panel (lo del panel) | T2 |
| 7.5 Rutas y componentes nuevos (lo del panel) | T3, T5, T6 y T7 |
| 8 El personal sube con URL firmada y revisión de bytes; la ruta del panel firma con la sesión por 120 s | T2 (`prepararFotoPanelAction`, `confirmarFotoPanelAction`), T3, T10 prueba 3 |
| 9 La tarjeta «Correos de la tienda» dice «mensajes sin leer» | T9 |
| 11 «Hoy»: «el más viejo lleva 5 h», enlace a `/panel/mensajes/<id>` para administradora y auxiliar, «Ver» a la bandeja filtrada | T8 (unit y `hoy-colas.admin.spec.ts`), T10 prueba 7 |
| 15.1 `menu-panel.test.ts`, `hoy-tareas.test.ts` y `acciones-chat-panel.test.ts` (el rol antes del service role) | T1, T8 y T2 |
| 15.2-1 La dueña ve el contador y «Sobre el pedido» con la foto, contesta, y Ana lo lee firmado «Saskesita» en menos de 15 s sin recargar | T10, Step 5 |
| 15.2-3 Todo, salvo «abrir antes de 15 min evita el correo» | T10 (pruebas 1 a 8). Esa línea es de P5·T7 (contrato, sección 4), que la agrega al final del mismo `describe` |
| G30 Axe en cada pantalla nueva | T10: la conversación (prueba 1), con el visor abierto (prueba 3) y la bandeja (prueba 5) |

**Marcadores:** `grep -nE "TBD|TODO|FIXME|similar a|etc\." docs/superpowers/plans/2026-12-28-chat-parte4-panel.md` solo encuentra esta línea y el `git grep` de la Task 11, que los busca en el código.

**Nombres y firmas:** los que usa una tarea son los que deja otra, y coinciden con las «Interfaces que comparte todo el plan»: `abrirConversacionAction`, `enviarMensajePanelAction`, `resolverConversacionAction`, `marcarLeidaPanelAction`, `leerConversacionPanelAction`, `prepararFotoPanelAction`, `confirmarFotoPanelAction`; `leerBandeja`, `leerConversacionPanel`, `mensajesDePedidoPanel`; `canalPanel`, `vistaDePanel`; `textoFotos` (T5, lo usa T7), `textoResuelta` (T6); `destinoConversacion`; `cuantoLleva`; y los cinco ayudantes de `chat-e2e.ts`.

**Prueba que falla primero:** cada tarea de código (T1 a T10) corre su prueba antes del código y dice con qué falla. T11 no escribe código.

## Notas para quien ejecuta

- **Orden y dependencias.** P4-1 antes de la Tarea 1. Las tareas van en orden: cada una usa lo que dejó la anterior (contrato, sección 4).
- **Lo que este plan agrega o cambia respecto al contrato** (cada punto, con su porqué en la tarea):
  - **T3:** la ruta de foto del panel lee `mensajes_fotos` con `.not("sha256", "is", null)`: una foto autorizada que nunca se confirmó no tiene bytes revisados y da 404. El contrato (5.9) lo dice así desde el 2026-12-29.
  - **T1:** además de lo que nombra el contrato, cambian `tests/unit/panel-layout-alertas.test.ts` y `tests/unit/caja-busqueda-panel.test.ts` (su doble de `createClient` necesita `.not(…)`) y `tests/acceso-personal.dinero.spec.ts` (el menú de la auxiliar suma «Mensajes»). **T7:** `tests/unit/panel-ficha-clienta.test.ts` (la ficha importa `config-publica` y el botón). Las cuatro, por «Si algo se rompe», 1.
  - **T4:** cambian además `tests/unit/mi-pedido-vista.test.ts`, `mi-pedido-chat.test.ts`, `cuenta-mensajes.test.ts` y `whatsapp-mi-pedido.test.ts`, y `chat-vista.test.ts` lleva un `vi.mock` arriba: `canal.ts` importa ahora `acciones-chat-panel.ts`, que trae `server-only`, y esas pruebas cargan `canal.ts` sin doble de las acciones del panel. Por «Si algo se rompe», 1; la sección 6 del contrato lo anota (renglones de `chat-vista.test.ts`, `mi-pedido-vista.test.ts` y de `mi-pedido-chat`, `cuenta-mensajes` y `whatsapp-mi-pedido`).
  - **T2:** la clave de Sentry de la firma de subida es `chat.panel.foto.firma`, con `{ conversacionId }`; el contrato no la fija.
  - **T4:** `canalPanel` envuelve cada acción en `seguroPanel`: un rechazo (red caída, origen ajeno) se vuelve `ERROR_DESCONOCIDO` con su texto, como `conFallo`, y `Conversacion` no truena.
  - **T7:** «Escribirle a la clienta» manda `clienteId: null` desde el pedido (la base encuentra la conversación de la cuenta dueña o la de la invitada) y `pedidoId: null` desde la ficha. «Abrir la conversación» lleva `?pedido=<id>`.
  - **T7:** la prueba de fuente del detalle del pedido acepta que P6·T7 sume variables al final del `Promise.all` (`paraConstancia`).
  - **T8:** el `switch (def.caso)` vive en `destinoCaso`, que `textoCaso` llama; el efecto es el del contrato (5.10).
  - **T10:** «Mensajes (1)» del diseño (15.2-1) se prueba contra la cuenta de la base en el mismo intento, no contra un 1 fijo: la base es compartida.
- **Lo que no es de esta parte:** «Abrir antes de 15 min evita el correo a la tienda» (15.2-3) y `adelantarAvisosChat` son de P5·T7, que los agrega al final de `tests/chat-panel.encendido.spec.ts` y de `tests/helpers/chat-e2e.ts`. P6·T6 agrega un `describe` al final de `tests/contract/acciones-chat-panel.test.ts` (contrato §6), que reusa los nombres `m`, `sesion`, `llamadas`, `PEDIDO` y `CONV` del `describe` de T2 y se ancla en la línea `  marcarLeidaPanelAction,` de su bloque de `import`; P6·T7 cambia el doble de `@/lib/datos/acciones-chat-panel` en `panel-vistas.test.ts`.
- **Para P5·T7:** la línea de `import` de `./helpers/chat-e2e` en `tests/chat-clienta.encendido.spec.ts` queda en varias líneas (T10, Step 5). Si P5 suma `adelantarAvisosChat`, la agrega a esa lista.
- **`chat-clienta.encendido.spec.ts` importa ahora `./helpers/panel-cobro`.** Con `EXIGIR_SESION=1` y sin `tests/.auth/admin.json`, ese módulo truena al cargar (B7 T1), como ya pasa con `corregir-envio.encendido.spec.ts`. Las specs encendidas corren después del proyecto `setup` (G15, paso 1).
- **La auxiliar y el almacén entran por la pantalla** (`entrarPorPantalla`) con su propio contexto y su IP; nunca se enrola un factor en la sesión compartida de la dueña (R14).
- **Lo que siembran las E2E** lo borra `limpiarTodo` (filas) y `borrarFotosChatDePrueba` (archivos del depósito `mensajes`) en el `afterAll`. La prueba nueva de `hoy-colas.admin.spec.ts` además saca su conversación de «Hoy» en su `finally`, como las demás de ese archivo.
- **Nada de producción.** Todo corre en la pila local del worktree (G8). Ninguna tarea de esta parte toca SQL: las funciones son de P1 y P2.
