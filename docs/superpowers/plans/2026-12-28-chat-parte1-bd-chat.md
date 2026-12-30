# Parte 1 · La base del chat: tablas, depósito y funciones (0053 §1–§5) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dejar en la base local, ya probadas, las tres tablas del chat (`conversaciones`, `mensajes` y `mensajes_fotos`), su disparador, su RLS, el depósito privado `mensajes` y las 22 funciones nuevas de la 0053 (7 internas, 6 de la clienta y 9 del personal), con sus tipos, los 13 códigos de error, las reglas puras de `src/lib/chat/reglas.ts`, las formas de `src/lib/chat/tipos.ts` y los ayudantes de prueba que usan las partes 2 a 7. Nada se enciende: `version_esquema()` sigue en 36 y la tienda sigue apagada.

**Architecture:** Un solo archivo, `saskesita/supabase/migrations/0053_chat.sql`, que la Tarea 1 crea con la cabecera completa, la guarda completa, §1, §2 y el cierre; las Tareas 2, 3 y 4 insertan §3, §4 y §5 inmediatamente antes de la línea `-- ── Cierre` (D11). Las tablas están cerradas: solo el personal lee (RLS con `es_personal`) y nadie escribe directo, ni el service role; todo pasa por funciones `SECURITY DEFINER` de `postgres`. Las seis de la clienta son de servidor (`_solo_servidor`, solo `service_role`) y regresan sus errores en `jsonb`; las nueve del personal son de `authenticated`, revisan el rol adentro y lanzan sus errores con `raise`. Las rondas, lo leído y los avisos viven en una sola interna, `_chat_registrar_mensaje`, que bloquea la conversación primero. Con la tienda apagada, las seis de la clienta y las cuatro del personal que escriben responden `CHAT_NO_DISPONIBLE`; por eso las pruebas que las ejercitan encienden la tienda **dentro** de una transacción que se deshace (`encenderEn(c)`, G6) y llaman las funciones en esa misma conexión (`rpcEn`).

**Tech Stack:** Postgres (plpgsql y sql) en la pila local de Supabase, Supabase Storage, TypeScript, Vitest (proyectos `unit`, `integracion` y `rls`), `pg`, `@supabase/supabase-js`.

**Spec:** `/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/docs/superpowers/specs/2026-12-24-chat-tienda-design.md`: 6.1, 6.2, 6.3, 7.1, 7.2 (menos `fotos_mensajes_por_borrar`), 7.4 (la parte pura de `reglas.ts`), 7.6 (los 13 códigos de la 0053), 8 (topes), 10 (los límites en la base), la cabecera y la guarda de 16.5, y de 15.1 las pruebas `chat.test.ts`, `chat-texto-gemela.test.ts`, `chat-limites.test.ts`, `tests/rls/chat.test.ts`, `chat-reglas.test.ts` y `errores-codigos.test.ts`.

**Contrato:** `/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/docs/superpowers/plans/2026-12-28-chat-00-contrato.md` (Parte 1; secciones 4, 5.1, 5.2, 5.3, 5.7, 5.8 y 5.12).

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

- **P1-1 · La tienda se enciende solo dentro de una transacción.** Las pruebas que llaman las seis funciones de la clienta o las cuatro del personal que escriben (`enviar_mensaje_panel`, `abrir_conversacion_panel`, `autorizar_foto_panel` y `registrar_foto_panel`) lo hacen dentro de `enTransaccion`, después de `encenderEn(c)`, y llaman la función en esa misma conexión con `rpcEn(c, …)`. Por la API (`sb.rpc`) solo se prueba lo que no depende de la tienda: los permisos, `ROL_INSUFICIENTE`, las lecturas del panel y la respuesta `CHAT_NO_DISPONIBLE` de la base apagada.
- **P1-2 · Las fotos de verdad suben fuera de la transacción.** `subirFotoClienta` y `subirFotoPanel` con `c` autorizan y registran dentro de `c`, pero suben el archivo con la API de Storage, que se comete. Por eso solo sirven en transacciones `read committed` (la de `enTransaccion`): en `repeatable read` la transacción no vería el objeto. Cada prueba que sube fotos termina con `borrarFotosChatDePrueba()` en su `afterAll`.
- **P1-3 · El contador global de fotos.** Las pruebas que tocan `chat_fotos:global` lo fijan dentro de su transacción (`delete` o `insert … on conflict`), nunca fuera: así no dependen de otras corridas y nada queda guardado.
- **P1-4 · Mismo instante dentro de una transacción.** `now()` no cambia dentro de una transacción: todos los mensajes de una prueba en `enTransaccion` tienen el mismo `creado_en`. Las pruebas de orden (bandeja) siembran con fechas explícitas (`sembrarMensaje({ creadoEn })` y `fijarMarcas`).
- **P1-5 · Prefijos.** Los commits de esta parte empiezan con `feat(0053):` o `test(0053):`.

## Mapa de archivos

| Archivo | Tarea | Qué |
|---|---|---|
| `saskesita/supabase/migrations/0053_chat.sql` | 1 | Crear: cabecera, guarda, §1 (tablas, índices, disparador y RLS), §2 (depósito y política) y el cierre |
| `saskesita/supabase/migrations/0053_chat.sql` | 2 | Modificar: §3, las seis internas `_chat_*`, antes de `-- ── Cierre` |
| `saskesita/supabase/migrations/0053_chat.sql` | 3 | Modificar: §4, las seis de la clienta, antes de `-- ── Cierre` |
| `saskesita/supabase/migrations/0053_chat.sql` | 4 | Modificar: §5, las nueve del personal, antes de `-- ── Cierre` |
| `saskesita/src/types/supabase.ts` | 1 | Modificar: tablas `conversaciones`, `mensajes` y `mensajes_fotos` |
| `saskesita/src/types/supabase.ts` | 2 | Modificar: las seis internas `_chat_*` |
| `saskesita/src/types/supabase.ts` | 3 | Modificar: las seis de la clienta |
| `saskesita/src/types/supabase.ts` | 4 | Modificar: las nueve del personal |
| `saskesita/src/lib/errores/codigos.ts` | 1, 2, 3 | Modificar: `MENSAJE_INMUTABLE` (1), 7 códigos (2) y 5 códigos (3), antes de `} as const satisfies Record<string, string>;` |
| `saskesita/tests/unit/errores-codigos.test.ts` | 1, 2, 3 | Modificar: un renglón por tarea antes del `];` de `DEL_CONTRATO` |
| `saskesita/tests/helpers/chat.ts` | 1 | Crear: `MimeFoto`, `bytesFoto`, `subirAlDeposito`, `sembrarConversacion`, `sembrarMensaje`, `sembrarFoto`, `MarcasConversacion`, `fijarMarcas`, `conversacion`, `mensajesDe` y `borrarFotosChatDePrueba` |
| `saskesita/tests/helpers/chat.ts` | 2 | Modificar (al final): `avisosChat`, `encenderEn` y `rpcEn` |
| `saskesita/tests/helpers/chat.ts` | 3 | Modificar (al final): `accesoChat`, `subirFotoClienta` y su ayudante interno `llamarChat` |
| `saskesita/tests/helpers/chat.ts` | 4 | Modificar (al final): `subirFotoPanel` |
| `saskesita/tests/helpers/limpieza.ts` | 1 | Modificar: fotos del depósito `mensajes` y las cuatro sentencias del chat |
| `saskesita/tests/integracion/chat.test.ts` | 1 | Crear: CHECK de `texto`, una conversación de un solo dueño, disparador, `set null` y cascadas |
| `saskesita/tests/integracion/chat.test.ts` | 2 | Modificar (`describe` al final): rondas, leído, `p_visto_hasta`, solo fotos, vacío, largo, fotos que no sirven, límite, avisos, `_chat_conversacion_clienta`, `_chat_fotos_vivas` y `_chat_sin_leer_desde` |
| `saskesita/tests/integracion/chat.test.ts` | 3 | Modificar (`describe` al final): tienda apagada (las seis), acceso por enlace y por sesión, `SIN_ACCESO`, `CHAT_EN_TU_CUENTA`, pedido ajeno o borrado, firma, páginas, fotos (autorizar, registrar y ver), leído de la clienta, pedido cancelado y dos conexiones que crean la misma conversación a la vez (cuenta e invitada) |
| `saskesita/tests/integracion/chat.test.ts` | 4 | Modificar (`describe` al final): las nueve del personal, tienda apagada, bandeja (orden, filtros, páginas y búsqueda), resuelta y reabierta |
| `saskesita/tests/rls/chat.test.ts` | 1 | Crear: tablas y depósito |
| `saskesita/tests/rls/chat.test.ts` | 3 | Modificar (`describe` al final): las seis de la clienta, solo service role |
| `saskesita/tests/rls/chat.test.ts` | 4 | Modificar (`describe` al final): las nueve del personal (anon, clienta, almacén y service role) y las siete internas, de nadie |
| `saskesita/src/lib/chat/reglas.ts` | 2 | Crear: constantes, `RUTA_FOTO`, `UUID`, `normalizarTextoChat`, `largoChat`, `ErrorMensaje` y `revisarMensaje` |
| `saskesita/src/lib/chat/tipos.ts` | 2 | Crear: las formas de 5.8 (menos `MensajeConstancia`, de P6·T6) |
| `saskesita/tests/unit/chat-reglas.test.ts` | 2 | Crear: normalización, `largoChat` y `revisarMensaje` |
| `saskesita/tests/integracion/chat-texto-gemela.test.ts` | 2 | Crear: la misma tabla en TS y en `public._chat_texto` |
| `saskesita/tests/integracion/chat-limites.test.ts` | 3 | Crear: el mensaje 21, 3 fotos por mensaje, 50 fotos vivas y la cuota diaria (MB, con el tamaño real de las confirmadas, y fotos) |
| `saskesita/tests/rls/funciones-servidor.test.ts` | 4 | Sin cambio: se corre (cubre las internas) |
| Fuera de git | — | Nada: esta parte no toca `.superpowers/` (G13) |

## Interfaces que comparte todo el plan

Copia exacta de las subsecciones del contrato que esta parte usa o produce: 5.1, 5.2, 5.3 (de la 3 a la 22), 5.7 (los códigos y dónde van), 5.8 (los tipos de la base, `tipos.ts` y `reglas.ts`) y 5.12 (`tests/helpers/chat.ts` y `tests/helpers/limpieza.ts`).

#### 5.1 El archivo de la 0053

**Archivo:** `saskesita/supabase/migrations/0053_chat.sql`. Lo crea P1·T1 con la cabecera, la guarda, §1, §2 y el cierre; cada tarea siguiente inserta su sección **inmediatamente antes** de la línea `-- ── Cierre`.

**Cabecera**, literal (P1·T1 la escribe completa, también lo de §6 a §9):
```sql
-- ============================================================================
-- Saskesita · 0053 · Chat entre clientas y la tienda
-- (diseño 2026-12-24 «chat entre clientas y la tienda», enmendado el 2026-12-28)
-- ----------------------------------------------------------------------------
-- Qué cambia y por qué:
-- - §1 Tablas conversaciones, mensajes y mensajes_fotos, con sus índices, el
--   disparador mensajes_inmutables y RLS: solo el personal lee y nadie escribe
--   directo; todo pasa por las funciones.
-- - §2 Depósito privado «mensajes» (5 MB; jpeg, png y webp) y su política de
--   lectura para la administradora y la auxiliar.
-- - §3 Las internas del chat: texto, conversación, mensaje, fotos vivas y
--   sin leer.
-- - §4 Las seis de la clienta (solo service role).
-- - §5 Las nueve del personal (authenticated; el rol se revisa adentro).
-- - §6 fotos_mensajes_por_borrar: las fotos sin fila que borra el cron.
-- - §7 _premisa_aviso y _render_aviso: tienda_mensaje_nuevo, te_contestamos
--   y con_cuenta en la rama de pedido.
-- - §8 mantenimiento_diario: borra lo del chat de más de 12 meses, primero.
-- - §9 tareas_hoy: la cola mensajes_sin_contestar.
-- Redefine tareas_hoy (0051), mantenimiento_diario (0046), _premisa_aviso y
-- _render_aviso (0039). No hay datos que migrar.
-- version_esquema() sigue en 36. Re-ejecutable.
-- Reversa: saskesita/supabase/reversa/reversa-0053.sql
-- Guía: docs/runbooks/antes-de-encender.md §0053
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';
```

**Guarda**, literal (P1·T1; P2·T6 la prueba y solo la cambia si falla):
```sql
do $$ begin
  -- Guarda de cadena (R2): lo que dejó la 0052.
  if to_regprocedure('public.corregir_envio_pedido(uuid,jsonb,text)') is null then
    raise exception 'Falta la 0052 (corregir_envio_pedido): aplícala antes';
  end if;
  -- Lo que la 0053 usa sin redefinir.
  if to_regprocedure('public.es_personal(public.rol_admin[])') is null
     or to_regprocedure('public._encolar_aviso(uuid,text,text,jsonb,text,timestamptz,timestamptz)') is null
     or to_regprocedure('public._acceso_pedido(text,text,uuid)') is null
     or to_regprocedure('public.consumir_rate_limit(text,integer,integer)') is null
     or to_regprocedure('public._solo_servidor()') is null
     or to_regprocedure('extensions.unaccent(regdictionary,text)') is null
     or not exists (select 1 from pg_ts_dict d
                     where d.dictname = 'unaccent' and d.dictnamespace = 'extensions'::regnamespace) then
    raise exception 'GUARDA_0053: falta es_personal, _encolar_aviso, _acceso_pedido, consumir_rate_limit o _solo_servidor (0036), o extensions.unaccent con su diccionario';
  end if;
  -- Las cuatro que la 0053 redefine: que existan y que sean las de la cadena (contenido, no huella).
  if to_regprocedure('public.tareas_hoy()') is null
     or to_regprocedure('public.mantenimiento_diario()') is null
     or to_regprocedure('public._premisa_aviso(public.avisos)') is null
     or to_regprocedure('public._render_aviso(public.avisos)') is null then
    raise exception 'GUARDA_0053: falta tareas_hoy, mantenimiento_diario, _premisa_aviso o _render_aviso';
  end if;
  if position('_enviados_sin_entregar()' in (select p.prosrc from pg_proc p
                                              where p.oid = 'public.tareas_hoy()'::regprocedure)) = 0 then
    raise exception 'GUARDA_0053: tareas_hoy no es la de la 0051 (sin _enviados_sin_entregar)';
  end if;
  if position('rate_limits' in (select p.prosrc from pg_proc p
                                 where p.oid = 'public.mantenimiento_diario()'::regprocedure)) = 0 then
    raise exception 'GUARDA_0053: mantenimiento_diario no es la de la 0046 (sin rate_limits)';
  end if;
  if position('avisame_disponible' in (select p.prosrc from pg_proc p
                                        where p.oid = 'public._premisa_aviso(public.avisos)'::regprocedure)) = 0 then
    raise exception 'GUARDA_0053: _premisa_aviso no es la de la 0039 (sin avisame_disponible)';
  end if;
  if position('avisame_disponible' in (select p.prosrc from pg_proc p
                                        where p.oid = 'public._render_aviso(public.avisos)'::regprocedure)) = 0 then
    raise exception 'GUARDA_0053: _render_aviso no es la de la 0039 (sin avisame_disponible)';
  end if;
end $$;
```
Las cuatro marcas siguen en las versiones de la 0053: por eso la 0053 corre dos veces.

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

**§1 (P1·T1).**
- Las tres tablas: literal del diseño 6.1 (los tres `create table if not exists`, sin las líneas de comentario `-- Índices: …`). Las tablas nacen completas: nadie les hace `alter` después en la 0053.
- `_mensajes_inmutables` y su disparador, literal:
  ```sql
  create or replace function public._mensajes_inmutables() returns trigger
    language plpgsql set search_path = ''
  as $$
  begin
    -- Columna por columna: el «on delete set null» de personal_id, acceso_id y pedido_id es un UPDATE y debe pasar.
    if new.id is distinct from old.id
       or new.texto is distinct from old.texto
       or new.autor is distinct from old.autor
       or new.conversacion_id is distinct from old.conversacion_id
       or new.creado_en is distinct from old.creado_en then
      raise exception 'MENSAJE_INMUTABLE';
    end if;
    return new;
  end;
  $$;
  revoke all on function public._mensajes_inmutables() from public, anon, authenticated, service_role;
  drop trigger if exists mensajes_inmutables on public.mensajes;
  create trigger mensajes_inmutables before update on public.mensajes
    for each row execute function public._mensajes_inmutables();
  ```
- Índices, literal (los nombres los fija este contrato; el diseño solo nombra dos):
  ```sql
  create index if not exists idx_conversaciones_esperando on public.conversaciones (esperando_desde) where esperando_desde is not null;
  create index if not exists idx_conversaciones_sin_leer on public.conversaciones (tienda_sin_leer_desde) where tienda_sin_leer_desde is not null;
  create index if not exists idx_conversaciones_ultimo on public.conversaciones (ultimo_mensaje_en desc);
  create index if not exists idx_mensajes_conversacion on public.mensajes (conversacion_id, id);
  create index if not exists idx_mensajes_pedido on public.mensajes (pedido_id, id) where pedido_id is not null;
  create index if not exists idx_mensajes_creado_en on public.mensajes (creado_en);
  create index if not exists idx_mensajes_acceso on public.mensajes (acceso_id) where acceso_id is not null;
  create index if not exists idx_mensajes_fotos_conversacion on public.mensajes_fotos (conversacion_id);
  create index if not exists idx_mensajes_fotos_mensaje on public.mensajes_fotos (mensaje_id) where mensaje_id is not null;
  create index if not exists idx_mensajes_fotos_subida on public.mensajes_fotos (subida_en);
  ```
- RLS, permisos y políticas, literal:
  ```sql
  alter table public.conversaciones enable row level security;
  alter table public.mensajes enable row level security;
  alter table public.mensajes_fotos enable row level security;
  revoke all on public.conversaciones, public.mensajes, public.mensajes_fotos from anon, authenticated, service_role;
  grant select on public.conversaciones, public.mensajes, public.mensajes_fotos to authenticated;
  drop policy if exists conversaciones_lee_personal on public.conversaciones;
  create policy conversaciones_lee_personal on public.conversaciones for select to authenticated
    using ((select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])));
  drop policy if exists mensajes_lee_personal on public.mensajes;
  create policy mensajes_lee_personal on public.mensajes for select to authenticated
    using ((select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])));
  drop policy if exists mensajes_fotos_lee_personal on public.mensajes_fotos;
  create policy mensajes_fotos_lee_personal on public.mensajes_fotos for select to authenticated
    using ((select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])));
  ```

**§2 (P1·T1)**, literal:
```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mensajes', 'mensajes', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists mensajes_select_personal on storage.objects;
create policy mensajes_select_personal on storage.objects
  for select to authenticated
  using (bucket_id = 'mensajes'
         and (select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])));
```
Sin políticas de insert, update ni delete en el depósito.

#### 5.2 Las funciones de la 0053: firma, atributos, permisos y dueña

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

#### 5.3 Qué hace cada función y qué regresa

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

#### 5.7 Códigos de error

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

#### 5.8 Tipos de la base y módulos de TypeScript

**`src/types/supabase.ts`** (G7). Cada entrada nueva va inmediatamente antes de la línea que **empieza** con el texto de la tabla (seis espacios de sangría), con la forma exacta que da `gen types`. Donde dos tareas usan la misma ancla, la segunda escribe debajo de la primera.

| Lo nuevo | Antes de la línea que empieza con | Tarea |
|---|---|---|
| Tabla `conversaciones` (Row, Insert, Update y Relationships) | `      cuenta_puntos: {` | P1·T1 |
| Tablas `mensajes` y `mensajes_fotos` | `      movimientos_inventario: {` | P1·T1 |
| `_chat_conversacion_clienta`, `_chat_crear_conversacion`, `_chat_fotos_vivas`, `_chat_registrar_mensaje`, `_chat_sin_leer_desde` y `_chat_texto` | `      _clabe_valida:` | P1·T2 |
| `autorizar_foto_clienta`; debajo, `autorizar_foto_panel` (P1·T4) | `      autorizar_subida_comprobante:` | P1·T3 |
| `enviar_mensaje_clienta`; debajo, `enviar_mensaje_panel` (P1·T4) | `      es_admin:` | P1·T3 |
| `foto_clienta`; debajo, `fotos_mensajes_por_borrar` (P2·T1) | `      iniciar_plazo_liquidacion:` | P1·T3 |
| `marcar_leida_clienta`; debajo, `marcar_leida_panel` (P1·T4) | `      marcar_preventa_lista:` | P1·T3 |
| `mensajes_clienta`; debajo, `mensajes_de_pedido_panel` (P1·T4) y `mensajes_para_constancia_panel` (P6·T1) | `      mi_pedido:` | P1·T3 |
| `registrar_foto_clienta`; debajo, `registrar_foto_panel` (P1·T4) | `      registrar_llegada: {` | P1·T3 |
| `abrir_conversacion_panel` | `      adjuntar_comprobante_panel:` | P1·T4 |
| `bandeja_mensajes_panel` | `      buscar_catalogo:` | P1·T4 |
| `conversacion_panel` | `      corregir_correo_pedido:` | P1·T4 |
| `resolver_conversacion_panel` | `      resumen_diario_tienda:` | P1·T4 |
| `_mensajes_constancia` | `      _mi_pedido_cancelacion:` | P6·T1 |
| `_constancia_chat` | `      _consumir_codigo:` | P6·T1 |
| `devoluciones.mensaje_id` | dentro de `      devoluciones: {`, después de cada una de sus tres líneas de `medio_regreso`: `number \| null` en Row y `?: number \| null` en Insert y Update | P6·T1 |

`_mensajes_inmutables` no va (es de disparador). Las cuatro que la 0053 redefine ya están, con la misma firma.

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

#### 5.12 Ayudantes de prueba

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

**`tests/helpers/limpieza.ts`** (P1·T1, D23). `limpiarPorMarca` borra con `session_replication_role = 'replica'`: no corren las cascadas ni los disparadores. Las conversaciones de prueba son las de `cliente_id in ${cl}` o `pedido_id in ${pe}`.
- Un bloque de Storage para el depósito `mensajes` (la carpeta es la conversación), como el de `devoluciones`, inmediatamente antes de la línea ``  // B4 T5: las fotos del daño de las devoluciones de prueba (bucket `devoluciones`, carpeta = la``.
- En `sentencias`, inmediatamente después de ``    `delete from public.avisos where pedido_id in ${pe}`,``, en este orden:
  1. los avisos del chat sin pedido: `tipo in ('tienda_mensaje_nuevo', 'te_contestamos')` y `datos->>'conversacion_id'` en las conversaciones de prueba;
  2. `mensajes_fotos` de esas conversaciones;
  3. `mensajes` de esas conversaciones;
  4. `conversaciones` de prueba.

---

### Task 1: Tablas, índices, disparador, RLS y depósito (§1 y §2), con la cabecera, la guarda y el cierre

**Files:**
- Create: `saskesita/supabase/migrations/0053_chat.sql`
- Create: `saskesita/tests/helpers/chat.ts`
- Create: `saskesita/tests/integracion/chat.test.ts`
- Create: `saskesita/tests/rls/chat.test.ts`
- Modify: `saskesita/src/types/supabase.ts`: antes de la línea `      cuenta_puntos: {` (hoy la 767) va `conversaciones`; antes de la línea `      movimientos_inventario: {` (hoy la 1166) van `mensajes` y `mensajes_fotos`.
- Modify: `saskesita/src/lib/errores/codigos.ts`: antes de la línea `} as const satisfies Record<string, string>;` (hoy la 245).
- Modify: `saskesita/tests/unit/errores-codigos.test.ts`: antes de la línea `];` que cierra `DEL_CONTRATO` (hoy la 99).
- Modify: `saskesita/tests/helpers/limpieza.ts`: antes de la línea ``  // B4 T5: las fotos del daño de las devoluciones de prueba (bucket `devoluciones`, carpeta = la`` (hoy la 138) y después de la línea ``    `delete from public.avisos where pedido_id in ${pe}`,`` (hoy la 81).
- Test: `saskesita/tests/integracion/chat.test.ts`, `saskesita/tests/rls/chat.test.ts`, `saskesita/tests/unit/errores-codigos.test.ts` y `saskesita/tests/unit/errores-codigos-sql.test.ts` (sin cambio).

**Interfaces:**
- Consumes: `public.es_personal(public.rol_admin[])` (0036), `public.clientes`, `public.pedidos`, `public.pedido_accesos`, `public.usuarios_admin`, `storage.buckets` y `storage.objects`; de las pruebas, `consultaPg`, `enTransaccion`, `errorSql` y `pedidoConToken` (`tests/helpers/pedido-confiable.ts`), `admin`, `anonimo`, `crearUsuario` y `crearAdmin` (`tests/helpers/clientes.ts`) y `limpiarTodo` (`tests/helpers/siembra.ts`).
- Produces: la cabecera, la guarda, §1, §2 y el cierre de 5.1; `public._mensajes_inmutables()` y el disparador `mensajes_inmutables` (función 1 de 5.2); las tablas `public.conversaciones`, `public.mensajes` y `public.mensajes_fotos` con sus diez índices y sus tres políticas; el depósito `mensajes` con `mensajes_select_personal`; el código `MENSAJE_INMUTABLE`; los tipos de las tres tablas; los ayudantes de 5.12 marcados P1·T1, más `subirAlDeposito`; la limpieza del chat en `limpiarPorMarca`.

- [ ] **Step 1: Confirmar la rama, la pila y que la base está en la 0052**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
git branch --show-current
# Esperado: feat/chat
git log --oneline -1
# Esperado: e3e6852 docs(chat): planes de las siete partes, escritos y revisados (o un commit de docs(chat) encima)
npx supabase status | grep -E "API URL|DB URL|Mailpit|Inbucket"
# Esperado: 54331, 54332 y 54334. Si sale 54321 o 54322, DETENTE (G8).
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select public.version_esquema(), to_regclass('public.conversaciones') is null, to_regprocedure('public.corregir_envio_pedido(uuid,jsonb,text)') is not null, coalesce((public._config('pedido_confiable')->>'activo')::boolean, false), exists (select 1 from storage.buckets where id = 'mensajes')"
# Esperado: 36|t|t|f|f
ls supabase/migrations/0053_* 2>/dev/null | wc -l
# Esperado: 0
```

Si la base no responde, levántala con `npx supabase start` desde `saskesita/` (solo la pila de este worktree, puertos 54331 a 54334). Si algo no da lo esperado, detente y avisa.

- [ ] **Step 2: Crear los ayudantes de prueba del chat**

Crear `saskesita/tests/helpers/chat.ts`:

```ts
/**
 * Ayudantes de las pruebas del chat (0053; contrato 5.12 y D23).
 *
 * - Siembran como `postgres`: con `c`, dentro de esa transacción; sin `c`, con su propia
 *   conexión, que se comete (la borra `limpiarPorMarca`, que conoce las tablas del chat). No
 *   pasan por las funciones: no mueven marcas ni encolan avisos.
 * - Las fotos de verdad se suben al depósito `mensajes` con el service role y se anotan para
 *   `borrarFotosChatDePrueba`: un objeto de Storage no se borra con SQL (lo impide el disparador
 *   `protect_objects_delete` de `storage.objects`).
 * - Las lecturas usan `to_jsonb`: así llegan como las da PostgREST (bigint como número y fechas
 *   como texto), con la forma de `Database`.
 * - Las tareas 2, 3 y 4 de la Parte 1 agregan sus ayudantes al final.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Client } from "pg";
import type { Database } from "@/types/supabase";
import { admin } from "./clientes";
import { consultaPg } from "./pedido-confiable";

type Tablas = Database["public"]["Tables"];

// P1·T1
export type MimeFoto = "image/jpeg" | "image/png" | "image/webp";

/** Los primeros bytes de cada tipo: los que revisa `firmaCoincide` (src/lib/archivos/firma-archivo.ts). */
const FIRMA: Record<MimeFoto, number[]> = {
  "image/jpeg": [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10],
  "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  "image/webp": [0x52, 0x49, 0x46, 0x46, 0x04, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50],
};

/** La extensión que pone la base en la ruta (autorizar_foto_*). */
const EXTENSION: Record<MimeFoto, "jpg" | "png" | "webp"> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const rutasSubidas: string[] = [];

async function filas<T>(texto: string, params: unknown[], c?: Client): Promise<T[]> {
  return c ? ((await c.query(texto, params)).rows as T[]) : consultaPg<T>(texto, params);
}

/** Bytes que pasan firmaCoincide para ese tipo, más 16 al azar: cada llamada da otro sha256. */
export function bytesFoto(mime: MimeFoto = "image/jpeg"): Buffer {
  return Buffer.concat([Buffer.from(FIRMA[mime]), randomBytes(16)]);
}

/** Sube `bytes` a `ruta` del depósito `mensajes` con el service role y la anota para borrarla. */
export async function subirAlDeposito(ruta: string, bytes: Buffer, mime: string): Promise<void> {
  const { error } = await admin().storage.from("mensajes").upload(ruta, bytes, { contentType: mime, upsert: false });
  if (error) throw new Error(`subirAlDeposito ${ruta}: ${error.message}`);
  rutasSubidas.push(ruta);
}

export async function sembrarConversacion(
  o: { clienteId?: string; pedidoId?: string; creadaEn?: Date },
  c?: Client,
): Promise<string> {
  const [f] = await filas<{ id: string }>(
    `insert into public.conversaciones (cliente_id, pedido_id, creada_en)
     values ($1, $2, coalesce($3::timestamptz, now()))
     returning id`,
    [o.clienteId ?? null, o.pedidoId ?? null, o.creadaEn ?? null],
    c,
  );
  return f.id;
}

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
): Promise<number> {
  const [f] = await filas<{ id: string }>(
    `insert into public.mensajes (conversacion_id, autor, texto, personal_id, pedido_id, acceso_id, creado_en)
     values ($1, $2, $3, $4, $5, $6, coalesce($7::timestamptz, now()))
     returning id`,
    [
      o.conversacionId,
      o.autor,
      o.texto ?? "Mensaje de prueba",
      o.personalId ?? null,
      o.pedidoId ?? null,
      o.accesoId ?? null,
      o.creadoEn ?? null,
    ],
    c,
  );
  return Number(f.id);
}

/**
 * Solo la fila, sin archivo en el depósito. `confirmada` pone un sha256 y un tamaño reales; sin
 * decirlo, una foto con `mensajeId` nace confirmada (el CHECK no deja mandar una sin confirmar) y
 * una sin `mensajeId` nace solo autorizada (sha256 nulo y 5 MB).
 */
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
): Promise<{ id: string; ruta: string }> {
  const mime = o.mime ?? "image/jpeg";
  const ruta = `${o.conversacionId}/${randomUUID()}.${EXTENSION[mime]}`;
  const confirmada = o.confirmada ?? o.mensajeId != null;
  const bytes = bytesFoto(mime);
  const [f] = await filas<{ id: string }>(
    `insert into public.mensajes_fotos
       (conversacion_id, mensaje_id, ruta, sha256, mime, tamano_bytes, subida_por, subida_en)
     values ($1, $2, $3, $4, $5, $6, $7, coalesce($8::timestamptz, now()))
     returning id`,
    [
      o.conversacionId,
      o.mensajeId ?? null,
      ruta,
      confirmada ? createHash("sha256").update(bytes).digest("hex") : null,
      mime,
      confirmada ? bytes.length : 5242880,
      o.subidaPor ?? "clienta",
      o.subidaEn ?? null,
    ],
    c,
  );
  return { id: f.id, ruta };
}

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

const COLUMNAS_MARCAS = [
  "estado",
  "esperando_desde",
  "tienda_leyo_hasta",
  "clienta_leyo_hasta",
  "tienda_sin_leer_desde",
  "clienta_sin_leer_desde",
  "ultimo_mensaje_en",
  "ultimo_autor",
] as const satisfies readonly (keyof MarcasConversacion)[];

/** Pone las marcas que lleguen (las demás no cambian). */
export async function fijarMarcas(id: string, marcas: MarcasConversacion, c?: Client): Promise<void> {
  const columnas = COLUMNAS_MARCAS.filter((k) => k in marcas);
  if (columnas.length === 0) return;
  const sets = columnas.map((k, i) => `${k} = $${i + 2}`).join(", ");
  await filas(
    `update public.conversaciones set ${sets} where id = $1`,
    [id, ...columnas.map((k) => marcas[k] ?? null)],
    c,
  );
}

export async function conversacion(id: string, c?: Client): Promise<Tablas["conversaciones"]["Row"] | null> {
  const [f] = await filas<{ fila: Tablas["conversaciones"]["Row"] }>(
    "select to_jsonb(cv) as fila from public.conversaciones cv where cv.id = $1",
    [id],
    c,
  );
  return f?.fila ?? null;
}

export async function mensajesDe(conversacionId: string, c?: Client): Promise<Tablas["mensajes"]["Row"][]> {
  const r = await filas<{ fila: Tablas["mensajes"]["Row"] }>(
    "select to_jsonb(m) as fila from public.mensajes m where m.conversacion_id = $1 order by m.id",
    [conversacionId],
    c,
  );
  return r.map((x) => x.fila);
}

/** Borra con la API de Storage, en tandas de 100, lo subido por estos ayudantes y `otras`. */
export async function borrarFotosChatDePrueba(otras: string[] = []): Promise<void> {
  const rutas = [...rutasSubidas.splice(0), ...otras];
  for (let i = 0; i < rutas.length; i += 100) {
    await admin().storage.from("mensajes").remove(rutas.slice(i, i + 100));
  }
}
```

- [ ] **Step 3: Escribir las pruebas que fallan**

Crear `saskesita/tests/integracion/chat.test.ts`:

```ts
/**
 * Chat (0053) contra la Supabase local (diseño 6, 7.1, 7.2 y 15.1). Cada tarea de la Parte 1
 * agrega su `describe` al final: T1 las tablas, el CHECK de `texto` y el disparador; T2 las
 * internas (rondas, leído y avisos); T3 las seis de la clienta; T4 las nueve del personal.
 * Lo que necesita la tienda encendida corre dentro de una transacción que se deshace
 * (`encenderEn`, G6). Se SALTA sin Supabase local.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mensajesDe, sembrarConversacion, sembrarFoto, sembrarMensaje } from "../helpers/chat";
import { crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion, errorSql, pedidoConToken } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("0053 · tablas, CHECK de texto y disparador (P1·T1)", () => {
  let ana: UsuarioPrueba;

  beforeAll(async () => {
    ana = await crearUsuario();
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("el CHECK de texto deja pasar lo normalizado y rechaza orillas, controles y más de 2,000", async () => {
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const insertar = (texto: string) =>
        errorSql(c, "insert into public.mensajes (conversacion_id, autor, texto) values ($1, 'clienta', $2)", [
          conv,
          texto,
        ]);
      // '' es un mensaje con solo fotos; la familia de emoji lleva ZWJ (U+200D), que se queda.
      const pasan = ["", "hola", "hola\nmundo", "a\tb", "👩‍👩‍👧‍👦", "x".repeat(2000), "😀".repeat(2000)];
      for (const t of pasan) expect(await insertar(t), JSON.stringify(t.slice(0, 20))).toBeNull();
      const fallan = [
        " hola",
        "hola\n",
        "a\rb",
        "\u00A0hola",
        "hola\u3000",
        "a\u0085b",
        "\u200Bhola",
        "hola\uFEFF",
        "x".repeat(2001),
      ];
      for (const t of fallan) {
        expect(await insertar(t), JSON.stringify(t.slice(0, 20))).toMatch(/mensajes_texto_check/);
      }
    });
  });

  it("una conversación es de una cuenta o de un pedido: ni de los dos, ni de ninguno, ni dos de la misma", async () => {
    const p = await pedidoConToken();
    await enTransaccion(async (c) => {
      const insertar = (clienteId: string | null, pedidoId: string | null) =>
        errorSql(c, "insert into public.conversaciones (cliente_id, pedido_id) values ($1, $2)", [clienteId, pedidoId]);
      expect(await insertar(ana.clienteId!, p.id)).toMatch(/conversaciones_check/);
      expect(await insertar(null, null)).toMatch(/conversaciones_check/);
      expect(await insertar(ana.clienteId!, null)).toBeNull();
      expect(await insertar(ana.clienteId!, null)).toMatch(/conversaciones_cliente_id_key/);
      expect(await insertar(null, p.id)).toBeNull();
      expect(await insertar(null, p.id)).toMatch(/conversaciones_pedido_id_key/);
    });
  }, 60_000);

  it("un mensaje no se puede cambiar: id, texto, autor, conversación ni fecha (MENSAJE_INMUTABLE)", async () => {
    const p = await pedidoConToken();
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const otra = await sembrarConversacion({ pedidoId: p.id }, c);
      const m = await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Hola" }, c);
      const cambiar = (set: string, params: unknown[] = []) =>
        errorSql(c, `update public.mensajes set ${set} where id = $1`, [m, ...params]);
      expect(await cambiar("texto = 'Otro'")).toMatch(/MENSAJE_INMUTABLE/);
      expect(await cambiar("autor = 'tienda'")).toMatch(/MENSAJE_INMUTABLE/);
      expect(await cambiar("conversacion_id = $2", [otra])).toMatch(/MENSAJE_INMUTABLE/);
      expect(await cambiar("creado_en = creado_en - interval '1 day'")).toMatch(/MENSAJE_INMUTABLE/);
      expect(await cambiar("id = default")).toMatch(/MENSAJE_INMUTABLE/);
      // Las llaves que se ponen en nulo con «on delete set null» sí cambian.
      expect(await cambiar("personal_id = null, pedido_id = null, acceso_id = null")).toBeNull();
      const [fila] = await mensajesDe(conv, c);
      expect(fila).toMatchObject({ id: m, texto: "Hola", autor: "clienta" });
    });
  }, 60_000);

  it("borrar el acceso con que se escribió deja acceso_id nulo, sin MENSAJE_INMUTABLE (la purga de accesos sigue)", async () => {
    const p = await pedidoConToken();
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ pedidoId: p.id }, c);
      const {
        rows: [acc],
      } = await c.query<{ id: string }>("select id from public.pedido_accesos where pedido_id = $1 limit 1", [p.id]);
      await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Con enlace", accesoId: acc.id }, c);
      expect(await errorSql(c, "delete from public.pedido_accesos where id = $1", [acc.id])).toBeNull();
      const [fila] = await mensajesDe(conv, c);
      expect(fila.acceso_id).toBeNull();
      expect(fila.texto).toBe("Con enlace");
    });
  }, 60_000);

  it("las fotos: la ruta va en la carpeta de su conversación y solo se pega a un mensaje una foto confirmada", async () => {
    const p = await pedidoConToken();
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const otra = await sembrarConversacion({ pedidoId: p.id }, c);
      const m = await sembrarMensaje({ conversacionId: conv, autor: "clienta" }, c);
      const insertar = (ruta: string, mensajeId: number | null, sha: string | null) =>
        errorSql(
          c,
          `insert into public.mensajes_fotos (conversacion_id, mensaje_id, ruta, sha256, mime, tamano_bytes, subida_por)
           values ($1, $2, $3, $4, 'image/jpeg', 100, 'clienta')`,
          [conv, mensajeId, ruta, sha],
        );
      const sha = "a".repeat(64);
      expect(await insertar(`${otra}/${randomUUID()}.jpg`, null, null)).toMatch(/mensajes_fotos_check/);
      expect(await insertar(`${conv}/${randomUUID()}.gif`, null, null)).toMatch(/mensajes_fotos_check/);
      expect(await insertar(`${conv}/${randomUUID()}.jpg`, m, null)).toMatch(/mensajes_fotos_check/);
      expect(await insertar(`${conv}/${randomUUID()}.jpg`, null, "no-es-hex")).toMatch(/mensajes_fotos_sha256_check/);
      expect(await insertar(`${conv}/${randomUUID()}.jpg`, m, sha)).toBeNull();
    });
  }, 60_000);

  it("los mensajes y sus fotos se van en cascada con su conversación", async () => {
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const m = await sembrarMensaje({ conversacionId: conv, autor: "clienta" }, c);
      await sembrarFoto({ conversacionId: conv, mensajeId: m }, c);
      await sembrarFoto({ conversacionId: conv }, c);
      expect(await errorSql(c, "delete from public.conversaciones where id = $1", [conv])).toBeNull();
      const {
        rows: [n],
      } = await c.query<{ mensajes: number; fotos: number }>(
        `select (select count(*)::int from public.mensajes where conversacion_id = $1) as mensajes,
                (select count(*)::int from public.mensajes_fotos where conversacion_id = $1) as fotos`,
        [conv],
      );
      expect(n).toEqual({ mensajes: 0, fotos: 0 });
    });
  });
});
```

Crear `saskesita/tests/rls/chat.test.ts`:

```ts
/**
 * RLS · chat (0053; diseño 6.3 y 15.1). Cada tarea de la Parte 1 agrega su `describe` al final:
 * T1 las tablas y el depósito; T3 las seis funciones de la clienta; T4 las nueve del personal.
 * Se SALTA sin Supabase local.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  borrarFotosChatDePrueba,
  bytesFoto,
  sembrarConversacion,
  sembrarMensaje,
  subirAlDeposito,
} from "../helpers/chat";
import { admin, anonimo, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const TABLAS = ["conversaciones", "mensajes", "mensajes_fotos"] as const;
const SIN_PERMISO_TABLA = /permission denied for table/;

describe.skipIf(!HAY_DB)("RLS · chat (0053): tablas y depósito (P1·T1)", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;
  let ana: UsuarioPrueba;
  let conv = "";
  let ruta = "";

  beforeAll(async () => {
    [jefa, aux, almacen, ana] = await Promise.all([
      crearAdmin(),
      crearAdmin("auxiliar"),
      crearAdmin("almacen"),
      crearUsuario(),
    ]);
    conv = await sembrarConversacion({ clienteId: ana.clienteId! });
    await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Hola, ¿tienen la figura?" });
    ruta = `${conv}/${randomUUID()}.jpg`;
    await subirAlDeposito(ruta, bytesFoto("image/jpeg"), "image/jpeg");
  }, 120_000);

  afterAll(async () => {
    await borrarFotosChatDePrueba();
    await limpiarTodo();
  }, 120_000);

  it("RLS encendida, una política de lectura por tabla y el disparador de los mensajes", async () => {
    const rls = await consultaPg<{ tabla: string; rls: boolean }>(
      `select c.relname::text as tabla, c.relrowsecurity as rls from pg_class c
        where c.oid in ('public.conversaciones'::regclass, 'public.mensajes'::regclass, 'public.mensajes_fotos'::regclass)
        order by 1`,
    );
    expect(rls).toEqual(TABLAS.map((t) => ({ tabla: t, rls: true })));
    const politicas = await consultaPg(
      `select tablename::text as tabla, policyname::text as politica, cmd, roles::text[] as roles
         from pg_policies where schemaname = 'public' and tablename = any($1) order by 1, 2`,
      [TABLAS],
    );
    expect(politicas).toEqual([
      { tabla: "conversaciones", politica: "conversaciones_lee_personal", cmd: "SELECT", roles: ["authenticated"] },
      { tabla: "mensajes", politica: "mensajes_lee_personal", cmd: "SELECT", roles: ["authenticated"] },
      { tabla: "mensajes_fotos", politica: "mensajes_fotos_lee_personal", cmd: "SELECT", roles: ["authenticated"] },
    ]);
    const disparadores = await consultaPg<{ tgname: string }>(
      "select tgname::text from pg_trigger where tgrelid = 'public.mensajes'::regclass and not tgisinternal",
    );
    expect(disparadores).toEqual([{ tgname: "mensajes_inmutables" }]);
  });

  it("permisos de las tablas: solo authenticated lee; nadie escribe, ni el service role", async () => {
    const privilegios = await consultaPg(
      `select t as tabla, r as rol, p as privilegio
         from unnest($1::text[]) t, unnest(array['anon', 'authenticated', 'service_role']) r,
              unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
        where has_table_privilege(r, 'public.' || t, p)
        order by 1, 2, 3`,
      [TABLAS],
    );
    expect(privilegios).toEqual(TABLAS.map((t) => ({ tabla: t, rol: "authenticated", privilegio: "SELECT" })));
  });

  it("anon no lee; la clienta y el almacén leen 0 filas; la administradora y la auxiliar sí leen", async () => {
    for (const t of TABLAS) {
      const r = await anonimo().from(t).select("*").limit(1);
      expect(r.error?.message ?? "", `anon ${t}`).toMatch(SIN_PERMISO_TABLA);
    }
    for (const quien of [ana, almacen]) {
      const c = await quien.sb.from("conversaciones").select("id").eq("id", conv);
      expect(c.error).toBeNull();
      expect(c.data).toEqual([]);
      const m = await quien.sb.from("mensajes").select("id").eq("conversacion_id", conv);
      expect(m.error).toBeNull();
      expect(m.data).toEqual([]);
    }
    for (const quien of [jefa, aux]) {
      const c = await quien.sb.from("conversaciones").select("id, cliente_id").eq("id", conv);
      expect(c.error, c.error?.message).toBeNull();
      expect(c.data).toEqual([{ id: conv, cliente_id: ana.clienteId }]);
      const m = await quien.sb.from("mensajes").select("texto").eq("conversacion_id", conv);
      expect(m.data).toEqual([{ texto: "Hola, ¿tienen la figura?" }]);
    }
  }, 60_000);

  it("nadie escribe directo por la API: ni la clienta, ni la administradora, ni el service role", async () => {
    for (const sb of [ana.sb, jefa.sb, admin()]) {
      const nueva = await sb.from("conversaciones").insert({ cliente_id: jefa.clienteId });
      expect(nueva.error?.message ?? "").toMatch(SIN_PERMISO_TABLA);
      const mensaje = await sb.from("mensajes").insert({ conversacion_id: conv, autor: "clienta", texto: "Directo" });
      expect(mensaje.error?.message ?? "").toMatch(SIN_PERMISO_TABLA);
      const cambio = await sb.from("conversaciones").update({ estado: "resuelta" }).eq("id", conv);
      expect(cambio.error?.message ?? "").toMatch(SIN_PERMISO_TABLA);
      const borra = await sb.from("mensajes").delete().eq("conversacion_id", conv);
      expect(borra.error?.message ?? "").toMatch(SIN_PERMISO_TABLA);
    }
    const [n] = await consultaPg<{ n: number }>(
      "select count(*)::int as n from public.mensajes where conversacion_id = $1",
      [conv],
    );
    expect(n.n).toBe(1);
  }, 60_000);

  it("depósito mensajes: privado, de 5 MB, solo jpeg, png y webp, con una sola política de lectura", async () => {
    const [b] = await consultaPg<{ public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(
      "select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'mensajes'",
    );
    expect(b.public).toBe(false);
    expect(Number(b.file_size_limit)).toBe(5_242_880);
    expect([...b.allowed_mime_types].sort()).toEqual(["image/jpeg", "image/png", "image/webp"]);
    const politicas = await consultaPg(
      `select policyname::text as politica, cmd, roles::text[] as roles from pg_policies
        where schemaname = 'storage' and tablename = 'objects'
          and (coalesce(qual, '') like '%''mensajes''%' or coalesce(with_check, '') like '%''mensajes''%')`,
    );
    expect(politicas).toEqual([{ politica: "mensajes_select_personal", cmd: "SELECT", roles: ["authenticated"] }]);
  });

  it("la clienta no lista, no baja ni sube; el almacén no firma; la administradora y la auxiliar firman", async () => {
    const lista = await ana.sb.storage.from("mensajes").list(conv);
    expect(lista.data ?? []).toEqual([]);
    const baja = await ana.sb.storage.from("mensajes").download(ruta);
    expect(baja.error).not.toBeNull();
    const sube = await ana.sb.storage
      .from("mensajes")
      .upload(`${conv}/${randomUUID()}.jpg`, bytesFoto("image/jpeg"), { contentType: "image/jpeg" });
    expect(sube.error).not.toBeNull();
    const firmaAlmacen = await almacen.sb.storage.from("mensajes").createSignedUrl(ruta, 60);
    expect(firmaAlmacen.data?.signedUrl ?? null).toBeNull();
    for (const quien of [jefa, aux]) {
      const ok = await quien.sb.storage.from("mensajes").createSignedUrl(ruta, 60);
      expect(ok.error, ok.error?.message).toBeNull();
      expect(ok.data?.signedUrl).toBeTruthy();
    }
  }, 60_000);

  it("nadie borra una foto salvo el service role por la API", async () => {
    const existe = async () =>
      (
        await consultaPg<{ n: number }>(
          "select count(*)::int as n from storage.objects where bucket_id = 'mensajes' and name = $1",
          [ruta],
        )
      )[0].n;
    for (const quien of [ana, jefa, aux]) {
      await quien.sb.storage.from("mensajes").remove([ruta]);
      expect(await existe(), "sigue la foto").toBe(1);
    }
    const r = await admin().storage.from("mensajes").remove([ruta]);
    expect(r.error, r.error?.message).toBeNull();
    expect(await existe()).toBe(0);
  }, 60_000);
});
```

En `saskesita/tests/unit/errores-codigos.test.ts`, inmediatamente antes de la línea `];` que cierra `DEL_CONTRATO` (la que sigue a `  "ENTREGA_YA_NO_EDITABLE", "TELEFONO_INVALIDO", "MOTIVO_CORRECCION_INVALIDO",`), agregar el renglón:

```ts
  "MENSAJE_INMUTABLE",
```

- [ ] **Step 4: Correrlas y verlas fallar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project unit tests/unit/errores-codigos.test.ts
# Esperado: FAIL en «traduce cada código del contrato a un mensaje propio»: DEL_CONTRATO trae
# MENSAJE_INMUTABLE y CODIGOS_ERROR no.
npx vitest run --project integracion tests/integracion/chat.test.ts
# Esperado: FAIL en las 6 pruebas: relation "public.conversaciones" does not exist.
npx vitest run --project rls tests/rls/chat.test.ts
# Esperado: FAIL en el beforeAll: relation "public.conversaciones" does not exist.
npx tsc --noEmit
# Esperado: error TS2339 en tests/helpers/chat.ts: Property 'conversaciones' (y 'mensajes') does not exist.
```

- [ ] **Step 5: Escribir la migración con la cabecera, la guarda, §1, §2 y el cierre**

Crear `saskesita/supabase/migrations/0053_chat.sql`:

```sql
-- ============================================================================
-- Saskesita · 0053 · Chat entre clientas y la tienda
-- (diseño 2026-12-24 «chat entre clientas y la tienda», enmendado el 2026-12-28)
-- ----------------------------------------------------------------------------
-- Qué cambia y por qué:
-- - §1 Tablas conversaciones, mensajes y mensajes_fotos, con sus índices, el
--   disparador mensajes_inmutables y RLS: solo el personal lee y nadie escribe
--   directo; todo pasa por las funciones.
-- - §2 Depósito privado «mensajes» (5 MB; jpeg, png y webp) y su política de
--   lectura para la administradora y la auxiliar.
-- - §3 Las internas del chat: texto, conversación, mensaje, fotos vivas y
--   sin leer.
-- - §4 Las seis de la clienta (solo service role).
-- - §5 Las nueve del personal (authenticated; el rol se revisa adentro).
-- - §6 fotos_mensajes_por_borrar: las fotos sin fila que borra el cron.
-- - §7 _premisa_aviso y _render_aviso: tienda_mensaje_nuevo, te_contestamos
--   y con_cuenta en la rama de pedido.
-- - §8 mantenimiento_diario: borra lo del chat de más de 12 meses, primero.
-- - §9 tareas_hoy: la cola mensajes_sin_contestar.
-- Redefine tareas_hoy (0051), mantenimiento_diario (0046), _premisa_aviso y
-- _render_aviso (0039). No hay datos que migrar.
-- version_esquema() sigue en 36. Re-ejecutable.
-- Reversa: saskesita/supabase/reversa/reversa-0053.sql
-- Guía: docs/runbooks/antes-de-encender.md §0053
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  -- Guarda de cadena (R2): lo que dejó la 0052.
  if to_regprocedure('public.corregir_envio_pedido(uuid,jsonb,text)') is null then
    raise exception 'Falta la 0052 (corregir_envio_pedido): aplícala antes';
  end if;
  -- Lo que la 0053 usa sin redefinir.
  if to_regprocedure('public.es_personal(public.rol_admin[])') is null
     or to_regprocedure('public._encolar_aviso(uuid,text,text,jsonb,text,timestamptz,timestamptz)') is null
     or to_regprocedure('public._acceso_pedido(text,text,uuid)') is null
     or to_regprocedure('public.consumir_rate_limit(text,integer,integer)') is null
     or to_regprocedure('public._solo_servidor()') is null
     or to_regprocedure('extensions.unaccent(regdictionary,text)') is null
     or not exists (select 1 from pg_ts_dict d
                     where d.dictname = 'unaccent' and d.dictnamespace = 'extensions'::regnamespace) then
    raise exception 'GUARDA_0053: falta es_personal, _encolar_aviso, _acceso_pedido, consumir_rate_limit o _solo_servidor (0036), o extensions.unaccent con su diccionario';
  end if;
  -- Las cuatro que la 0053 redefine: que existan y que sean las de la cadena (contenido, no huella).
  if to_regprocedure('public.tareas_hoy()') is null
     or to_regprocedure('public.mantenimiento_diario()') is null
     or to_regprocedure('public._premisa_aviso(public.avisos)') is null
     or to_regprocedure('public._render_aviso(public.avisos)') is null then
    raise exception 'GUARDA_0053: falta tareas_hoy, mantenimiento_diario, _premisa_aviso o _render_aviso';
  end if;
  if position('_enviados_sin_entregar()' in (select p.prosrc from pg_proc p
                                              where p.oid = 'public.tareas_hoy()'::regprocedure)) = 0 then
    raise exception 'GUARDA_0053: tareas_hoy no es la de la 0051 (sin _enviados_sin_entregar)';
  end if;
  if position('rate_limits' in (select p.prosrc from pg_proc p
                                 where p.oid = 'public.mantenimiento_diario()'::regprocedure)) = 0 then
    raise exception 'GUARDA_0053: mantenimiento_diario no es la de la 0046 (sin rate_limits)';
  end if;
  if position('avisame_disponible' in (select p.prosrc from pg_proc p
                                        where p.oid = 'public._premisa_aviso(public.avisos)'::regprocedure)) = 0 then
    raise exception 'GUARDA_0053: _premisa_aviso no es la de la 0039 (sin avisame_disponible)';
  end if;
  if position('avisame_disponible' in (select p.prosrc from pg_proc p
                                        where p.oid = 'public._render_aviso(public.avisos)'::regprocedure)) = 0 then
    raise exception 'GUARDA_0053: _render_aviso no es la de la 0039 (sin avisame_disponible)';
  end if;
end $$;

-- ── §1 · Tablas, índices, disparador y RLS
create table if not exists public.conversaciones (
  id                     uuid primary key default gen_random_uuid(),
  cliente_id             uuid unique references public.clientes(id) on delete cascade,  -- con cuenta
  pedido_id              uuid unique references public.pedidos(id) on delete cascade,   -- invitada
  estado                 text not null default 'abierta' check (estado in ('abierta','resuelta')),
  resuelta_en            timestamptz,
  resuelta_por           uuid references public.usuarios_admin(id) on delete set null,
  creada_en              timestamptz not null default now(),
  ultimo_mensaje_en      timestamptz,             -- nulo = todavía sin mensajes
  ultimo_autor           text check (ultimo_autor in ('clienta','tienda')),
  esperando_desde        timestamptz,             -- «sin contestar» desde
  tienda_leyo_hasta      bigint not null default 0,
  tienda_sin_leer_desde  timestamptz,             -- «sin leer por la tienda» desde (menú)
  clienta_leyo_hasta     bigint not null default 0,
  clienta_sin_leer_desde timestamptz,
  check (num_nonnulls(cliente_id, pedido_id) = 1)
);

create table if not exists public.mensajes (
  id              bigint generated always as identity primary key,
  conversacion_id uuid not null references public.conversaciones(id) on delete cascade,
  autor           text not null check (autor in ('clienta','tienda')),
  personal_id     uuid references public.usuarios_admin(id) on delete set null,  -- quién contestó
  acceso_id       uuid references public.pedido_accesos(id) on delete set null,  -- con qué enlace entró
  pedido_id       uuid references public.pedidos(id) on delete set null,         -- «Sobre el pedido…»
  texto           text not null                                                  -- '' = solo fotos (decisión 16)
                  check (char_length(texto) <= 2000
                         and texto !~ '[\x01-\x08\x0B-\x1F\x7F-\x9F]'
                         and texto !~ '^[ \t\n\u00A0\u2000-\u200B\u2028\u2029\u202F\u205F\u3000\uFEFF]|[ \t\n\u00A0\u2000-\u200B\u2028\u2029\u202F\u205F\u3000\uFEFF]$'),
  creado_en       timestamptz not null default now(),
  check (autor = 'tienda' or personal_id is null)
);

create table if not exists public.mensajes_fotos (
  id              uuid primary key default gen_random_uuid(),
  conversacion_id uuid not null references public.conversaciones(id) on delete cascade,
  mensaje_id      bigint references public.mensajes(id) on delete cascade,  -- nulo = pendiente, sin mandar
  ruta            text not null unique,
  sha256          text check (sha256 ~ '^[0-9a-f]{64}$'),                   -- nulo = autorizada, sin confirmar
  mime            text not null check (mime in ('image/jpeg','image/png','image/webp')),
  tamano_bytes    int not null check (tamano_bytes between 1 and 5242880),  -- autorizada: 5242880; confirmada: el real
  subida_por      text not null check (subida_por in ('clienta','tienda')),
  personal_id     uuid references public.usuarios_admin(id) on delete set null,
  subida_en       timestamptz not null default now(),                        -- cuando se autorizó
  check (ruta ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
         and split_part(ruta, '/', 1) = conversacion_id::text),
  check (mensaje_id is null or sha256 is not null)                           -- solo se manda una confirmada
);

create or replace function public._mensajes_inmutables() returns trigger
  language plpgsql set search_path = ''
as $$
begin
  -- Columna por columna: el «on delete set null» de personal_id, acceso_id y pedido_id es un UPDATE y debe pasar.
  if new.id is distinct from old.id
     or new.texto is distinct from old.texto
     or new.autor is distinct from old.autor
     or new.conversacion_id is distinct from old.conversacion_id
     or new.creado_en is distinct from old.creado_en then
    raise exception 'MENSAJE_INMUTABLE';
  end if;
  return new;
end;
$$;
revoke all on function public._mensajes_inmutables() from public, anon, authenticated, service_role;
drop trigger if exists mensajes_inmutables on public.mensajes;
create trigger mensajes_inmutables before update on public.mensajes
  for each row execute function public._mensajes_inmutables();
comment on function public._mensajes_inmutables() is
  '0053: disparador mensajes_inmutables; un mensaje no cambia de id, texto, autor, conversación ni fecha (el set null de sus llaves sí pasa).';

create index if not exists idx_conversaciones_esperando on public.conversaciones (esperando_desde) where esperando_desde is not null;
create index if not exists idx_conversaciones_sin_leer on public.conversaciones (tienda_sin_leer_desde) where tienda_sin_leer_desde is not null;
create index if not exists idx_conversaciones_ultimo on public.conversaciones (ultimo_mensaje_en desc);
create index if not exists idx_mensajes_conversacion on public.mensajes (conversacion_id, id);
create index if not exists idx_mensajes_pedido on public.mensajes (pedido_id, id) where pedido_id is not null;
create index if not exists idx_mensajes_creado_en on public.mensajes (creado_en);
create index if not exists idx_mensajes_acceso on public.mensajes (acceso_id) where acceso_id is not null;
create index if not exists idx_mensajes_fotos_conversacion on public.mensajes_fotos (conversacion_id);
create index if not exists idx_mensajes_fotos_mensaje on public.mensajes_fotos (mensaje_id) where mensaje_id is not null;
create index if not exists idx_mensajes_fotos_subida on public.mensajes_fotos (subida_en);

alter table public.conversaciones enable row level security;
alter table public.mensajes enable row level security;
alter table public.mensajes_fotos enable row level security;
revoke all on public.conversaciones, public.mensajes, public.mensajes_fotos from anon, authenticated, service_role;
grant select on public.conversaciones, public.mensajes, public.mensajes_fotos to authenticated;
drop policy if exists conversaciones_lee_personal on public.conversaciones;
create policy conversaciones_lee_personal on public.conversaciones for select to authenticated
  using ((select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])));
drop policy if exists mensajes_lee_personal on public.mensajes;
create policy mensajes_lee_personal on public.mensajes for select to authenticated
  using ((select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])));
drop policy if exists mensajes_fotos_lee_personal on public.mensajes_fotos;
create policy mensajes_fotos_lee_personal on public.mensajes_fotos for select to authenticated
  using ((select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])));

-- ── §2 · Depósito mensajes y su política
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mensajes', 'mensajes', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists mensajes_select_personal on storage.objects;
create policy mensajes_select_personal on storage.objects
  for select to authenticated
  using (bucket_id = 'mensajes'
         and (select public.es_personal('{administradora,auxiliar}'::public.rol_admin[])));

-- ── Cierre
notify pgrst, 'reload schema';

commit;
```

- [ ] **Step 6: Aplicarla dos veces en la base local**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql
# Esperado, las dos veces: BEGIN, SET, SET, DO, CREATE TABLE (la segunda: NOTICE «already exists, skipping»),
# CREATE FUNCTION, REVOKE, DROP TRIGGER, CREATE TRIGGER, COMMENT, CREATE INDEX…, ALTER TABLE…, REVOKE, GRANT,
# DROP POLICY, CREATE POLICY…, INSERT 0 1, DROP POLICY, CREATE POLICY, NOTIFY, COMMIT. Sin ERROR.
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select public.version_esquema(), coalesce((public._config('pedido_confiable')->>'activo')::boolean, false), (select count(*) from pg_indexes where schemaname = 'public' and indexname like 'idx_%' and tablename in ('conversaciones','mensajes','mensajes_fotos'))"
# Esperado: 36|f|10
```

- [ ] **Step 7: Los tipos de las tres tablas, el código y la limpieza**

En `saskesita/src/types/supabase.ts`, inmediatamente antes de la línea `      cuenta_puntos: {`, agregar:

```ts
      conversaciones: {
        Row: {
          clienta_leyo_hasta: number
          clienta_sin_leer_desde: string | null
          cliente_id: string | null
          creada_en: string
          esperando_desde: string | null
          estado: string
          id: string
          pedido_id: string | null
          resuelta_en: string | null
          resuelta_por: string | null
          tienda_leyo_hasta: number
          tienda_sin_leer_desde: string | null
          ultimo_autor: string | null
          ultimo_mensaje_en: string | null
        }
        Insert: {
          clienta_leyo_hasta?: number
          clienta_sin_leer_desde?: string | null
          cliente_id?: string | null
          creada_en?: string
          esperando_desde?: string | null
          estado?: string
          id?: string
          pedido_id?: string | null
          resuelta_en?: string | null
          resuelta_por?: string | null
          tienda_leyo_hasta?: number
          tienda_sin_leer_desde?: string | null
          ultimo_autor?: string | null
          ultimo_mensaje_en?: string | null
        }
        Update: {
          clienta_leyo_hasta?: number
          clienta_sin_leer_desde?: string | null
          cliente_id?: string | null
          creada_en?: string
          esperando_desde?: string | null
          estado?: string
          id?: string
          pedido_id?: string | null
          resuelta_en?: string | null
          resuelta_por?: string | null
          tienda_leyo_hasta?: number
          tienda_sin_leer_desde?: string | null
          ultimo_autor?: string | null
          ultimo_mensaje_en?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "conversaciones_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: true
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversaciones_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: true
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversaciones_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: true
            referencedRelation: "v_pagos_esperando"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "conversaciones_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: true
            referencedRelation: "v_pagos_tardios"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "conversaciones_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: true
            referencedRelation: "v_revisiones_por_revisar"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "conversaciones_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: true
            referencedRelation: "v_rondas_abiertas"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "conversaciones_resuelta_por_fkey"
            columns: ["resuelta_por"]
            isOneToOne: false
            referencedRelation: "usuarios_admin"
            referencedColumns: ["id"]
          },
        ]
      }
```

En el mismo archivo, inmediatamente antes de la línea `      movimientos_inventario: {`, agregar:

```ts
      mensajes: {
        Row: {
          acceso_id: string | null
          autor: string
          conversacion_id: string
          creado_en: string
          id: number
          pedido_id: string | null
          personal_id: string | null
          texto: string
        }
        Insert: {
          acceso_id?: string | null
          autor: string
          conversacion_id: string
          creado_en?: string
          id?: never
          pedido_id?: string | null
          personal_id?: string | null
          texto: string
        }
        Update: {
          acceso_id?: string | null
          autor?: string
          conversacion_id?: string
          creado_en?: string
          id?: never
          pedido_id?: string | null
          personal_id?: string | null
          texto?: string
        }
        Relationships: [
          {
            foreignKeyName: "mensajes_acceso_id_fkey"
            columns: ["acceso_id"]
            isOneToOne: false
            referencedRelation: "pedido_accesos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mensajes_conversacion_id_fkey"
            columns: ["conversacion_id"]
            isOneToOne: false
            referencedRelation: "conversaciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mensajes_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mensajes_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_esperando"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "mensajes_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_tardios"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "mensajes_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_revisiones_por_revisar"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "mensajes_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "v_rondas_abiertas"
            referencedColumns: ["pedido_id"]
          },
          {
            foreignKeyName: "mensajes_personal_id_fkey"
            columns: ["personal_id"]
            isOneToOne: false
            referencedRelation: "usuarios_admin"
            referencedColumns: ["id"]
          },
        ]
      }
      mensajes_fotos: {
        Row: {
          conversacion_id: string
          id: string
          mensaje_id: number | null
          mime: string
          personal_id: string | null
          ruta: string
          sha256: string | null
          subida_en: string
          subida_por: string
          tamano_bytes: number
        }
        Insert: {
          conversacion_id: string
          id?: string
          mensaje_id?: number | null
          mime: string
          personal_id?: string | null
          ruta: string
          sha256?: string | null
          subida_en?: string
          subida_por: string
          tamano_bytes: number
        }
        Update: {
          conversacion_id?: string
          id?: string
          mensaje_id?: number | null
          mime?: string
          personal_id?: string | null
          ruta?: string
          sha256?: string | null
          subida_en?: string
          subida_por?: string
          tamano_bytes?: number
        }
        Relationships: [
          {
            foreignKeyName: "mensajes_fotos_conversacion_id_fkey"
            columns: ["conversacion_id"]
            isOneToOne: false
            referencedRelation: "conversaciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mensajes_fotos_mensaje_id_fkey"
            columns: ["mensaje_id"]
            isOneToOne: false
            referencedRelation: "mensajes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mensajes_fotos_personal_id_fkey"
            columns: ["personal_id"]
            isOneToOne: false
            referencedRelation: "usuarios_admin"
            referencedColumns: ["id"]
          },
        ]
      }
```

Comparar con lo que da la base, sin tocar el repo (G7):

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx supabase gen types typescript --local > /private/tmp/claude-503/s/627131783102/scratchpad/tipos-p1t1.ts
for t in conversaciones mensajes mensajes_fotos; do
  diff <(awk "/^      $t: \\{/,/^      }/" /private/tmp/claude-503/s/627131783102/scratchpad/tipos-p1t1.ts) \
       <(awk "/^      $t: \\{/,/^      }/" src/types/supabase.ts) && echo "$t igual"
done
# Esperado: conversaciones igual, mensajes igual, mensajes_fotos igual.
```

Si `diff` muestra una diferencia, se copia la forma de `gen types` (por ejemplo, el valor de `isOneToOne` o el orden de las relaciones), sin cambiar los nombres de las columnas. La ruta del scratchpad es la de la sesión que ejecuta; usa la tuya.

En `saskesita/src/lib/errores/codigos.ts`, inmediatamente antes de la línea `} as const satisfies Record<string, string>;`, agregar:

```ts
  // Chat (0053): diseño 7.6.
  MENSAJE_INMUTABLE: "Los mensajes no se pueden cambiar.",
```

En `saskesita/tests/helpers/limpieza.ts`, inmediatamente antes de la línea ``  // B4 T5: las fotos del daño de las devoluciones de prueba (bucket `devoluciones`, carpeta = la``, agregar:

```ts
  // Chat (0053; contrato D23): las fotos de las conversaciones de prueba (bucket `mensajes`, carpeta =
  // la conversación), antes de borrar las filas que dicen cuáles son. Por la API de Storage, como
  // las de abajo. Sin la 0053, nada.
  try {
    const { rows } = await c.query<{ name: string }>(
      `select o.name from storage.objects o
        where o.bucket_id = 'mensajes'
          and split_part(o.name, '/', 1) in
              (select id::text from public.conversaciones where cliente_id in ${cl} or pedido_id in ${pe})`,
      [m],
    );
    const rutas = rows.map((r) => r.name);
    for (let i = 0; i < rutas.length; i += 100) {
      await admin().storage.from("mensajes").remove(rutas.slice(i, i + 100));
    }
  } catch {
    /* sin la 0053 o sin Storage: no hay fotos que borrar */
  }

```

En el mismo archivo, inmediatamente después de la línea ``    `delete from public.avisos where pedido_id in ${pe}`,``, agregar:

```ts
    // Chat (0053; contrato D23): en modo `replica` las cascadas no corren; de hijos a padres. Los
    // avisos del chat de una cuenta no cuelgan de un pedido: se borran por su conversación.
    `delete from public.avisos where tipo in ('tienda_mensaje_nuevo', 'te_contestamos')
        and datos->>'conversacion_id' in
            (select id::text from public.conversaciones where cliente_id in ${cl} or pedido_id in ${pe})`,
    `delete from public.mensajes_fotos where conversacion_id in
        (select id from public.conversaciones where cliente_id in ${cl} or pedido_id in ${pe})`,
    `delete from public.mensajes where conversacion_id in
        (select id from public.conversaciones where cliente_id in ${cl} or pedido_id in ${pe})`,
    `delete from public.conversaciones where cliente_id in ${cl} or pedido_id in ${pe}`,
```

- [ ] **Step 8: Correr las pruebas y verlas pasar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project unit tests/unit/errores-codigos.test.ts tests/unit/errores-codigos-sql.test.ts
# Esperado: PASS (la -sql lee la 0053: MENSAJE_INMUTABLE ya tiene su texto; los textos de la guarda llevan espacios).
npx vitest run --project integracion tests/integracion/chat.test.ts
# Esperado: PASS, 6 pruebas.
npx vitest run --project rls tests/rls/chat.test.ts
# Esperado: PASS, 7 pruebas.
npx tsc --noEmit
# Esperado: sin errores.
npx eslint tests/helpers/chat.ts tests/helpers/limpieza.ts tests/integracion/chat.test.ts tests/rls/chat.test.ts src/lib/errores/codigos.ts tests/unit/errores-codigos.test.ts
# Esperado: sin errores.
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select count(*) from public.conversaciones c join public.clientes cl on cl.id = c.cliente_id where cl.email like 'qa0%'"
# Esperado: 0 (la limpieza borró las conversaciones de prueba que se cometieron).
```

Si `errores-codigos-sql.test.ts` falla con un texto de la guarda, revisa que la línea copiada tenga sus espacios (G14): no se cambia la guarda (5.1).

- [ ] **Step 9: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/supabase/migrations/0053_chat.sql saskesita/src/types/supabase.ts \
  saskesita/src/lib/errores/codigos.ts saskesita/tests/unit/errores-codigos.test.ts \
  saskesita/tests/helpers/chat.ts saskesita/tests/helpers/limpieza.ts \
  saskesita/tests/integracion/chat.test.ts saskesita/tests/rls/chat.test.ts
git commit -m "$(cat <<'EOF'
feat(0053): tablas del chat, disparador, RLS y depósito mensajes

Cabecera, guarda y cierre de la 0053 con §1 (conversaciones, mensajes y
mensajes_fotos, sus diez índices, mensajes_inmutables y RLS de solo
lectura para el personal) y §2 (depósito privado de 5 MB y su política).
Suma MENSAJE_INMUTABLE, los tipos de las tres tablas, los ayudantes de
prueba del chat y su limpieza por marca.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: Internas y rondas (§3), con `reglas.ts` (lo puro) y `tipos.ts`

**Files:**
- Create: `saskesita/src/lib/chat/reglas.ts`
- Create: `saskesita/src/lib/chat/tipos.ts`
- Create: `saskesita/tests/unit/chat-reglas.test.ts`
- Create: `saskesita/tests/integracion/chat-texto-gemela.test.ts`
- Modify: `saskesita/supabase/migrations/0053_chat.sql`: §3 inmediatamente antes de la línea `-- ── Cierre`.
- Modify: `saskesita/src/types/supabase.ts`: antes de la línea `      _clabe_valida: { Args: { p_clabe: string }; Returns: boolean }` (empieza con `      _clabe_valida:`; hoy la 2490).
- Modify: `saskesita/src/lib/errores/codigos.ts`: debajo de `  MENSAJE_INMUTABLE: "Los mensajes no se pueden cambiar.",`, antes de `} as const satisfies Record<string, string>;`.
- Modify: `saskesita/tests/unit/errores-codigos.test.ts`: renglón nuevo debajo de `  "MENSAJE_INMUTABLE",`, antes del `];` de `DEL_CONTRATO`.
- Modify: `saskesita/tests/helpers/chat.ts`: la línea `import { consultaPg } from "./pedido-confiable";` y, al final, `avisosChat`, `encenderEn` y `rpcEn`.
- Modify: `saskesita/tests/integracion/chat.test.ts`: las líneas `import` de arriba y un `describe` al final.
- Test: `saskesita/tests/unit/chat-reglas.test.ts`, `saskesita/tests/integracion/chat-texto-gemela.test.ts`, `saskesita/tests/integracion/chat.test.ts`, `saskesita/tests/unit/errores-codigos.test.ts` y `saskesita/tests/unit/errores-codigos-sql.test.ts`.

**Interfaces:**
- Consumes: las tablas de la Tarea 1; `public._acceso_pedido(text,text,uuid)` (`0036_pedido_confiable.sql:1067`, regresa `pedido_id`, `acceso_id` y `por_sesion`), `public._encolar_aviso(uuid,text,text,jsonb,text,timestamptz,timestamptz)` (`0036:1121`; con la tienda apagada deja el aviso descartado con `'inactivo'`), `public.consumir_rate_limit(text,integer,integer)` (`0029_rate_limit_autopurga.sql:12`); de las pruebas, `comoServicio`, `comoUsuario` y `comoPostgres` (`tests/helpers/pedido-confiable.ts:73-92`).
- Produces: las funciones 2 a 7 de 5.2 (`_chat_texto`, `_chat_crear_conversacion`, `_chat_conversacion_clienta`, `_chat_fotos_vivas`, `_chat_sin_leer_desde` y `_chat_registrar_mensaje`) con lo de 5.3; sus tipos; los códigos `CHAT_ESPERA`, `CHAT_MENSAJE_VACIO`, `CHAT_TEXTO_LARGO`, `CHAT_FOTOS_MAXIMO`, `CHAT_FOTO_VENCIDA`, `CHAT_NO_EXISTE` y `CHAT_EN_TU_CUENTA`; `src/lib/chat/reglas.ts` y `src/lib/chat/tipos.ts` de 5.8; `avisosChat` (5.12) y, además, `encenderEn` y `rpcEn` en `tests/helpers/chat.ts`.

- [ ] **Step 1: Las pruebas puras que fallan**

Crear `saskesita/tests/unit/chat-reglas.test.ts`:

```ts
/**
 * Reglas puras del chat (diseño 7.4 y 15.1; contrato 5.8). P1·T2 crea este archivo con la
 * normalización, `largoChat` y `revisarMensaje`; P3·T1 y P6·T6 agregan su `describe` al final.
 */
import { describe, expect, it } from "vitest";
import {
  INTERVALO_MS,
  largoChat,
  MAX_FOTOS_CONVERSACION,
  MAX_FOTOS_MENSAJE,
  MAX_TEXTO,
  normalizarTextoChat,
  revisarMensaje,
  RUTA_FOTO,
  UUID,
} from "@/lib/chat/reglas";

describe("reglas del chat: texto, largo y revisión (P1·T2)", () => {
  it("las constantes del diseño", () => {
    expect([MAX_TEXTO, MAX_FOTOS_MENSAJE, MAX_FOTOS_CONVERSACION, INTERVALO_MS]).toEqual([2000, 3, 50, 10_000]);
  });

  it("CRLF pasa a LF y el \\r suelto se quita", () => {
    expect(normalizarTextoChat("a\r\nb")).toBe("a\nb");
    expect(normalizarTextoChat("a\rb")).toBe("ab");
    expect(normalizarTextoChat("línea 1\r\n\r\nlínea 2")).toBe("línea 1\n\nlínea 2");
  });

  it("quita los controles C0 y C1, también \\u0000, y deja \\t y \\n", () => {
    expect(normalizarTextoChat("a\u0000b\u0007c\u001fd\u007fe\u0085f\u009fg")).toBe("abcdefg");
    expect(normalizarTextoChat("a\tb\nc")).toBe("a\tb\nc");
  });

  it("recorta las orillas: espacios, saltos, NBSP, U+3000, ZWSP, BOM y los separadores de línea", () => {
    expect(normalizarTextoChat("\u00A0\u3000\u200B\uFEFF hola \n\t\u2028\u2029\u202F\u205F")).toBe("hola");
    expect(normalizarTextoChat("\u2000\u2001\u200Ahola")).toBe("hola");
    expect(normalizarTextoChat(" \r\n a \r\n ")).toBe("a");
    expect(normalizarTextoChat("  \n\u00A0 ")).toBe("");
    // Por dentro no se toca nada.
    expect(normalizarTextoChat("hola\u00A0\u3000mundo")).toBe("hola\u00A0\u3000mundo");
  });

  it("la ZWJ (U+200D) se queda: arma las familias de emoji", () => {
    expect(normalizarTextoChat("👩‍👩‍👧")).toBe("👩‍👩‍👧");
    expect(normalizarTextoChat("‍hola")).toBe("‍hola");
  });

  it("es idempotente", () => {
    for (const t of [" \r\nhola\r\n ", "a\u0085\u00A0", "\uFEFF\u200B x \u3000", "😀 ", "\t\n"]) {
      expect(normalizarTextoChat(normalizarTextoChat(t))).toBe(normalizarTextoChat(t));
    }
  });

  it("largoChat cuenta puntos de código, como char_length", () => {
    expect("\u{1F600}".length).toBe(2);
    expect(largoChat("\u{1F600}")).toBe(1);
    expect(largoChat("😀".repeat(2000))).toBe(2000);
    expect(largoChat("👩‍👩‍👧")).toBe(5);
    expect(largoChat("")).toBe(0);
  });

  it("revisarMensaje sigue el orden de la base: largo, fotos y vacío", () => {
    expect(revisarMensaje("x".repeat(2001), 4)).toBe("CHAT_TEXTO_LARGO");
    expect(revisarMensaje("", 4)).toBe("CHAT_FOTOS_MAXIMO");
    expect(revisarMensaje("  \n\u00A0 ", 0)).toBe("CHAT_MENSAJE_VACIO");
    expect(revisarMensaje("", 0)).toBe("CHAT_MENSAJE_VACIO");
    expect(revisarMensaje("", 1)).toBeNull();
    expect(revisarMensaje("😀".repeat(2000), 3)).toBeNull();
    // Se mide después de normalizar: las orillas no cuentan.
    expect(revisarMensaje(` ${"x".repeat(2000)} `, 0)).toBeNull();
  });

  it("RUTA_FOTO es la forma del CHECK de mensajes_fotos.ruta; UUID, la de un id", () => {
    const u = "0f8fad5b-d9cb-469f-a165-70867728950e";
    expect(RUTA_FOTO.test(`${u}/${u}.jpg`)).toBe(true);
    expect(RUTA_FOTO.test(`${u}/${u}.webp`)).toBe(true);
    expect(RUTA_FOTO.test(`${u}/${u}.gif`)).toBe(false);
    expect(RUTA_FOTO.test(`../${u}.jpg`)).toBe(false);
    expect(RUTA_FOTO.test(`pedidos/${u}/${u}.jpg`)).toBe(false);
    expect(UUID.test(u)).toBe(true);
    expect(UUID.test(u.toUpperCase())).toBe(true);
    expect(UUID.test("no-es-un-uuid")).toBe(false);
  });
});
```

Crear `saskesita/tests/integracion/chat-texto-gemela.test.ts`:

```ts
/**
 * Chat (0053) · gemelas: `normalizarTextoChat` y `largoChat` (navegador y acciones) dan lo
 * mismo que `public._chat_texto` y `char_length` (base) en la misma tabla de casos (diseño 6.1,
 * 7.1 y 7.4). `\u0000` no va en la tabla: Postgres no guarda ese carácter (lo cubre
 * chat-reglas.test.ts). Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { largoChat, MAX_TEXTO, normalizarTextoChat } from "@/lib/chat/reglas";
import { sembrarConversacion } from "../helpers/chat";
import { crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg, enTransaccion, errorSql } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

const CASOS = [
  "",
  "hola",
  " hola ",
  "\r\nhola\r\n",
  "a\rb",
  "a\r\nb",
  "línea 1\r\n\r\nlínea 2",
  "\u0001a\u0008b\u000bc\u001fd",
  "a\u007fb\u0085c\u009fd",
  "\u00A0hola\u00A0",
  "\u3000hola\u3000",
  "\u200Bhola\u200B",
  "\uFEFFhola\uFEFF",
  "\u2028hola\u2029",
  "\u202Fhola\u205F",
  "\u2000\u2001\u200Ahola",
  "hola\u00A0\u3000mundo",
  "👩‍👩‍👧‍👦",
  "‍hola‍",
  "a\tb\nc",
  "\t\n  \n\t",
  "\u0085\u00A0hola\u0085",
  "¿Tienen la figura de Kuromi? 🐰",
  "😀".repeat(2000),
  ` ${"x".repeat(2000)} `,
  "x".repeat(2001),
];

describe.skipIf(!HAY_DB)("0053 · _chat_texto y normalizarTextoChat son gemelas (P1·T2)", () => {
  let ana: UsuarioPrueba;

  beforeAll(async () => {
    ana = await crearUsuario();
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("la misma tabla da el mismo texto y el mismo largo en TS y en la base", async () => {
    const filas = await consultaPg<{ i: number; t: string; n: number }>(
      `select c.i::int as i, public._chat_texto(c.t) as t, char_length(public._chat_texto(c.t))::int as n
         from unnest($1::text[]) with ordinality as c(t, i)
        order by c.i`,
      [CASOS],
    );
    expect(filas).toHaveLength(CASOS.length);
    for (const f of filas) {
      const caso = CASOS[f.i - 1];
      const ts = normalizarTextoChat(caso);
      expect(f.t, JSON.stringify(caso.slice(0, 20))).toBe(ts);
      expect(f.n, JSON.stringify(caso.slice(0, 20))).toBe(largoChat(ts));
    }
  });

  it("_chat_texto es idempotente", async () => {
    const [f] = await consultaPg<{ iguales: boolean }>(
      `select bool_and(public._chat_texto(public._chat_texto(t)) = public._chat_texto(t)) as iguales
         from unnest($1::text[]) t`,
      [CASOS],
    );
    expect(f.iguales).toBe(true);
  });

  it("lo normalizado de hasta 2,000 entra en el CHECK de texto", async () => {
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      for (const caso of CASOS) {
        const t = normalizarTextoChat(caso);
        if (largoChat(t) > MAX_TEXTO) continue;
        const error = await errorSql(
          c,
          "insert into public.mensajes (conversacion_id, autor, texto) values ($1, 'clienta', $2)",
          [conv, t],
        );
        expect(error, JSON.stringify(caso.slice(0, 20))).toBeNull();
      }
    });
  });
});
```

- [ ] **Step 2: Correrlas y verlas fallar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project unit tests/unit/chat-reglas.test.ts
# Esperado: FAIL: Failed to resolve import "@/lib/chat/reglas".
npx vitest run --project integracion tests/integracion/chat-texto-gemela.test.ts
# Esperado: FAIL: Failed to resolve import "@/lib/chat/reglas".
```

- [ ] **Step 3: Crear `reglas.ts` y `tipos.ts`**

Crear `saskesita/src/lib/chat/reglas.ts`:

```ts
/**
 * Reglas puras del chat (diseño 7.4; contrato 5.8). No importa nada de servidor ni de React: lo
 * usan el navegador, las acciones y las pruebas. `normalizarTextoChat` y `largoChat` son las
 * gemelas de `public._chat_texto` y de `char_length` (0053 §3); chat-texto-gemela.test.ts las
 * compara. P3·T1 y P6·T6 agregan lo suyo al final.
 */
export const MAX_TEXTO = 2000;
export const MAX_FOTOS_MENSAJE = 3;
export const MAX_FOTOS_CONVERSACION = 50;
export const INTERVALO_MS = 10_000;
/** La forma de la ruta de una foto: la misma del CHECK de mensajes_fotos.ruta. */
export const RUTA_FOTO = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CONTROLES = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g; // Cc salvo \t y \n
const ORILLA = "[ \\t\\n\\u00A0\\u2000-\\u200B\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF]";
const ORILLAS = new RegExp(`^${ORILLA}+|${ORILLA}+$`, "g");
export const normalizarTextoChat = (t: string) =>
  t.replace(/\r\n/g, "\n").replace(CONTROLES, "").replace(ORILLAS, "");
/** Como char_length de Postgres: puntos de código. "\u{1F600}".length es 2; aquí, 1. */
export const largoChat = (t: string) => Array.from(t).length;

export type ErrorMensaje = "CHAT_TEXTO_LARGO" | "CHAT_FOTOS_MAXIMO" | "CHAT_MENSAJE_VACIO";
/** Normaliza y revisa en el orden de _chat_registrar_mensaje: largo, fotos y vacío. */
export function revisarMensaje(texto: string, fotos: number): ErrorMensaje | null {
  const t = normalizarTextoChat(texto);
  if (largoChat(t) > MAX_TEXTO) return "CHAT_TEXTO_LARGO";
  if (fotos > MAX_FOTOS_MENSAJE) return "CHAT_FOTOS_MAXIMO";
  if (t === "" && fotos === 0) return "CHAT_MENSAJE_VACIO";
  return null;
}
```

Crear `saskesita/src/lib/chat/tipos.ts` (literal de 5.8; P6·T6 agrega `MensajeConstancia` al final):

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

- [ ] **Step 4: Correr las pruebas puras y verlas pasar; la gemela sigue fallando**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project unit tests/unit/chat-reglas.test.ts
# Esperado: PASS, 9 pruebas.
npx vitest run --project integracion tests/integracion/chat-texto-gemela.test.ts
# Esperado: FAIL: function public._chat_texto(text) does not exist.
```

- [ ] **Step 5: Los ayudantes de la tarea y las pruebas de las internas que fallan**

En `saskesita/tests/helpers/chat.ts`, la línea:

```ts
import { consultaPg } from "./pedido-confiable";
```

pasa a:

```ts
import { comoPostgres, comoServicio, comoUsuario, consultaPg } from "./pedido-confiable";
```

y al final del archivo se agrega:

```ts

// P1·T2
/** Los avisos con `datos->>'conversacion_id'` igual a esa conversación, por `id`. */
export async function avisosChat(conversacionId: string, c?: Client): Promise<Tablas["avisos"]["Row"][]> {
  const r = await filas<{ fila: Tablas["avisos"]["Row"] }>(
    "select to_jsonb(a) as fila from public.avisos a where a.datos->>'conversacion_id' = $1 order by a.id",
    [conversacionId],
    c,
  );
  return r.map((x) => x.fila);
}

/** Enciende la tienda dentro de la transacción `c`: se deshace con ella (G6). */
export async function encenderEn(c: Client): Promise<void> {
  await c.query(
    "update public.configuracion set valor = jsonb_set(valor, '{activo}', 'true') where clave = 'pedido_confiable'",
  );
}

/** Quién llama en `rpcEn`: postgres, el service role (la tienda web) o una usuaria con sesión. */
export type QuienLlama = "postgres" | "servidor" | { userId: string };

/**
 * Llama `public.<fn>(arg => valor, …)` dentro de la transacción `c`, como `quien`, en un savepoint:
 * un error no tumba la transacción. Regresa el resultado o el mensaje del error. Los `bigint` que
 * regresa una función llegan como texto (pg); los de un `jsonb`, como número.
 */
export async function rpcEn<T = unknown>(
  c: Client,
  quien: QuienLlama,
  fn: string,
  args: Record<string, unknown>,
): Promise<{ data: T | null; error: string | null }> {
  const nombres = Object.keys(args);
  for (const n of [fn, ...nombres]) {
    if (!/^[a-z_][a-z0-9_]*$/.test(n)) throw new Error(`rpcEn: nombre inválido «${n}»`);
  }
  await c.query("savepoint rpc_en");
  try {
    if (quien === "servidor") await comoServicio(c);
    else if (quien !== "postgres") await comoUsuario(c, quien.userId);
    const r = await c.query<{ r: T }>(
      `select public.${fn}(${nombres.map((n, i) => `${n} => $${i + 1}`).join(", ")}) as r`,
      nombres.map((n) => args[n]),
    );
    await comoPostgres(c);
    await c.query("release savepoint rpc_en");
    return { data: r.rows[0].r, error: null };
  } catch (e) {
    await c.query("rollback to savepoint rpc_en");
    await comoPostgres(c);
    return { data: null, error: (e as Error).message };
  }
}
```

En `saskesita/tests/integracion/chat.test.ts`, las líneas de arriba:

```ts
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mensajesDe, sembrarConversacion, sembrarFoto, sembrarMensaje } from "../helpers/chat";
```

pasan a:

```ts
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  avisosChat,
  conversacion,
  encenderEn,
  fijarMarcas,
  mensajesDe,
  rpcEn,
  sembrarConversacion,
  sembrarFoto,
  sembrarMensaje,
} from "../helpers/chat";
```

y al final del archivo se agrega:

```ts

type Registro = { ok: boolean; mensaje_id?: number; error?: string };

describe.skipIf(!HAY_DB)("0053 · internas: rondas, leído, texto, fotos, límite y avisos (P1·T2)", () => {
  let ana: UsuarioPrueba;
  const AHORA = Date.now();
  const hace = (horas: number) => new Date(AHORA - horas * 3_600_000);

  beforeAll(async () => {
    ana = await crearUsuario();
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** _chat_registrar_mensaje como postgres, dentro de `c`. */
  async function registrar(
    c: Client,
    o: {
      conv: string;
      autor: "clienta" | "tienda";
      texto?: string;
      fotos?: (string | null)[];
      visto?: number;
      pedidoId?: string | null;
    },
  ): Promise<Registro> {
    const r = await rpcEn<Registro>(c, "postgres", "_chat_registrar_mensaje", {
      p_conversacion_id: o.conv,
      p_autor: o.autor,
      p_personal_id: null,
      p_acceso_id: null,
      p_pedido_id: o.pedidoId ?? null,
      p_texto: o.texto ?? "Hola",
      p_fotos: o.fotos ?? [],
      p_visto_hasta: o.visto ?? 0,
    });
    if (r.error) throw new Error(r.error);
    return r.data!;
  }
  const idDe = (r: Registro) => {
    if (!r.ok) throw new Error(r.error);
    return r.mensaje_id!;
  };
  /** now() de la transacción con el formato de to_jsonb (el de `conversacion()`). */
  const ahoraEn = async (c: Client) =>
    (await c.query<{ a: string }>("select to_jsonb(now()) #>> '{}' as a")).rows[0].a;
  const VACIO = { ok: false, error: "CHAT_MENSAJE_VACIO" };
  const LARGO = { ok: false, error: "CHAT_TEXTO_LARGO" };
  const VENCIDA = { ok: false, error: "CHAT_FOTO_VENCIDA" };

  it("rondas: la clienta abre una, la tienda contesta y abre la suya; un aviso por ronda, a los 15 minutos", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const t0 = await ahoraEn(c);
      const m1 = idDe(await registrar(c, { conv, autor: "clienta", texto: "Hola" }));
      expect(await conversacion(conv, c)).toMatchObject({
        estado: "abierta",
        ultimo_autor: "clienta",
        ultimo_mensaje_en: t0,
        esperando_desde: t0,
        tienda_sin_leer_desde: t0,
        clienta_sin_leer_desde: null,
        tienda_leyo_hasta: 0,
        clienta_leyo_hasta: 0,
      });

      // Con la ronda abierta, otro mensaje de la clienta no mueve sus marcas ni encola otro aviso.
      await fijarMarcas(conv, { esperando_desde: hace(1), tienda_sin_leer_desde: hace(1) }, c);
      const m2 = idDe(await registrar(c, { conv, autor: "clienta", texto: "¿Siguen ahí?", visto: m1 }));
      let cv = (await conversacion(conv, c))!;
      expect(new Date(cv.esperando_desde!).getTime()).toBe(hace(1).getTime());
      expect(new Date(cv.tienda_sin_leer_desde!).getTime()).toBe(hace(1).getTime());
      expect(cv.clienta_leyo_hasta).toBe(m1);

      // La tienda contesta habiendo visto hasta m2: cierra «sin contestar» y abre la ronda de la clienta.
      const m3 = idDe(await registrar(c, { conv, autor: "tienda", texto: "Sí, aquí estamos", visto: m2 }));
      expect(await conversacion(conv, c)).toMatchObject({
        estado: "abierta",
        ultimo_autor: "tienda",
        ultimo_mensaje_en: t0,
        esperando_desde: null,
        tienda_leyo_hasta: m2,
        tienda_sin_leer_desde: null,
        clienta_sin_leer_desde: t0,
      });
      await registrar(c, { conv, autor: "tienda", texto: "¿Te ayudo con algo más?", visto: m3 });

      // La clienta escribe habiendo visto solo m3: m4 sigue sin leer; la tienda ya había leído todo: ronda nueva.
      const m5 = idDe(await registrar(c, { conv, autor: "clienta", texto: "Gracias", visto: m3 }));
      expect(await conversacion(conv, c)).toMatchObject({
        clienta_leyo_hasta: m3,
        clienta_sin_leer_desde: t0,
        tienda_sin_leer_desde: t0,
        esperando_desde: t0,
      });

      // p_visto_hasta no pasa del último mensaje que había antes de este.
      const m6 = idDe(await registrar(c, { conv, autor: "clienta", texto: "Listo", visto: 999_999_999_999 }));
      cv = (await conversacion(conv, c))!;
      expect(cv.clienta_leyo_hasta).toBe(m5);
      expect(cv.clienta_sin_leer_desde).toBeNull();
      expect(m6).toBeGreaterThan(m5);

      const avisos = await avisosChat(conv, c);
      expect(avisos.map((a) => [a.tipo, a.para, a.clave_idem, a.pedido_id, a.descartado_en])).toEqual([
        ["tienda_mensaje_nuevo", "tienda", `chat:tienda:${m1}`, null, null],
        ["te_contestamos", "clienta", `chat:clienta:${m3}`, null, null],
        ["tienda_mensaje_nuevo", "tienda", `chat:tienda:${m5}`, null, null],
      ]);
      expect(avisos[0].datos).toEqual({ conversacion_id: conv, mensaje_id: m1 });
      const {
        rows: [tiempos],
      } = await c.query(
        `select bool_and(enviar_desde = now() + interval '15 minutes') as quince,
                bool_and(caduca_en = now() + interval '7 days') as siete
           from public.avisos where datos->>'conversacion_id' = $1`,
        [conv],
      );
      expect(tiempos).toEqual({ quince: true, siete: true });
    });
  }, 60_000);

  it("con la tienda apagada el aviso nace descartado con 'inactivo'", async () => {
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      idDe(await registrar(c, { conv, autor: "clienta" }));
      const [a] = await avisosChat(conv, c);
      expect(a.ultimo_error).toBe("inactivo");
      expect(a.descartado_en).not.toBeNull();
    });
  });

  it("el aviso de una invitada lleva su pedido; el de una cuenta, el pedido marcado (a la tienda) o ninguno (a la clienta)", async () => {
    const invitada = await pedidoConToken();
    const deAna = await pedidoConToken({ sb: ana.sb });
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const convInvitada = await sembrarConversacion({ pedidoId: invitada.id }, c);
      const a1 = idDe(await registrar(c, { conv: convInvitada, autor: "clienta" }));
      await registrar(c, { conv: convInvitada, autor: "tienda", visto: a1 });
      const convAna = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const b1 = idDe(await registrar(c, { conv: convAna, autor: "clienta", pedidoId: deAna.id }));
      await registrar(c, { conv: convAna, autor: "tienda", visto: b1, pedidoId: deAna.id });
      expect((await avisosChat(convInvitada, c)).map((a) => [a.tipo, a.pedido_id])).toEqual([
        ["tienda_mensaje_nuevo", invitada.id],
        ["te_contestamos", invitada.id],
      ]);
      expect((await avisosChat(convAna, c)).map((a) => [a.tipo, a.pedido_id])).toEqual([
        ["tienda_mensaje_nuevo", deAna.id],
        ["te_contestamos", null],
      ]);
    });
  }, 90_000);

  it("un mensaje con solo fotos guarda texto '' y pega sus fotos, de la clienta y de la tienda, y abre la ronda", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const f1 = await sembrarFoto({ conversacionId: conv, subidaPor: "clienta", confirmada: true }, c);
      const f2 = await sembrarFoto({ conversacionId: conv, subidaPor: "clienta", confirmada: true }, c);
      const m1 = idDe(await registrar(c, { conv, autor: "clienta", texto: " \n ", fotos: [f1.id, f2.id] }));
      const f3 = await sembrarFoto({ conversacionId: conv, subidaPor: "tienda", confirmada: true }, c);
      const m2 = idDe(await registrar(c, { conv, autor: "tienda", texto: "", fotos: [f3.id], visto: m1 }));
      expect((await mensajesDe(conv, c)).map((m) => [m.id, m.autor, m.texto])).toEqual([
        [m1, "clienta", ""],
        [m2, "tienda", ""],
      ]);
      const {
        rows: [pegadas],
      } = await c.query(
        `select count(*) filter (where mensaje_id = $2)::int as de_m1, count(*) filter (where mensaje_id = $3)::int as de_m2
           from public.mensajes_fotos where conversacion_id = $1`,
        [conv, m1, m2],
      );
      expect(pegadas).toEqual({ de_m1: 2, de_m2: 1 });
      expect((await avisosChat(conv, c)).map((a) => a.tipo)).toEqual(["tienda_mensaje_nuevo", "te_contestamos"]);
    });
  });

  it("texto: vacío o solo espacios da CHAT_MENSAJE_VACIO; 2,001 da CHAT_TEXTO_LARGO; 2,000 emojis pasan; se guarda normalizado", async () => {
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const cuatro = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
      expect(await registrar(c, { conv, autor: "clienta", texto: "" })).toEqual(VACIO);
      expect(await registrar(c, { conv, autor: "clienta", texto: " \n\u00A0\u3000\t " })).toEqual(VACIO);
      expect(await registrar(c, { conv, autor: "tienda", texto: "" })).toEqual(VACIO);
      expect(await registrar(c, { conv, autor: "clienta", texto: "x".repeat(2001) })).toEqual(LARGO);
      // El orden de la base: largo, fotos y vacío.
      expect(await registrar(c, { conv, autor: "clienta", texto: "x".repeat(2001), fotos: cuatro })).toEqual(LARGO);
      expect(await registrar(c, { conv, autor: "clienta", texto: "", fotos: cuatro })).toEqual({
        ok: false,
        error: "CHAT_FOTOS_MAXIMO",
      });
      const emojis = idDe(await registrar(c, { conv, autor: "clienta", texto: "😀".repeat(2000) }));
      const normal = idDe(await registrar(c, { conv, autor: "clienta", texto: " \r\nHola\r\nmundo\u0085 \u00A0" }));
      const filas = await mensajesDe(conv, c);
      expect(filas.map((m) => m.id)).toEqual([emojis, normal]);
      expect(filas[1].texto).toBe("Hola\nmundo");
      expect(await registrar(c, { conv: randomUUID(), autor: "clienta" })).toEqual({
        ok: false,
        error: "CHAT_NO_EXISTE",
      });
    });
  });

  it("una foto de otra conversación, del otro lado, ya mandada, sin confirmar, de más de 24 h, repetida o nula da CHAT_FOTO_VENCIDA y no inserta nada", async () => {
    const p = await pedidoConToken();
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const otra = await sembrarConversacion({ pedidoId: p.id }, c);
      const m0 = await sembrarMensaje({ conversacionId: conv, autor: "clienta" }, c);
      const buena = await sembrarFoto({ conversacionId: conv, confirmada: true }, c);
      const malas = [
        (await sembrarFoto({ conversacionId: otra, confirmada: true }, c)).id,
        (await sembrarFoto({ conversacionId: conv, subidaPor: "tienda", confirmada: true }, c)).id,
        (await sembrarFoto({ conversacionId: conv, mensajeId: m0 }, c)).id,
        (await sembrarFoto({ conversacionId: conv, confirmada: false }, c)).id,
        (await sembrarFoto({ conversacionId: conv, confirmada: true, subidaEn: hace(25) }, c)).id,
      ];
      for (const mala of malas) {
        expect(await registrar(c, { conv, autor: "clienta", texto: "Con foto", fotos: [buena.id, mala] })).toEqual(
          VENCIDA,
        );
      }
      expect(await registrar(c, { conv, autor: "clienta", fotos: [buena.id, buena.id] })).toEqual(VENCIDA);
      expect(await registrar(c, { conv, autor: "clienta", fotos: [buena.id, null] })).toEqual(VENCIDA);
      expect((await mensajesDe(conv, c)).map((m) => m.id)).toEqual([m0]);
      const {
        rows: [f],
      } = await c.query("select mensaje_id from public.mensajes_fotos where id = $1", [buena.id]);
      expect(f.mensaje_id).toBeNull();
      // La buena sola sí sirve.
      expect((await registrar(c, { conv, autor: "clienta", fotos: [buena.id] })).ok).toBe(true);
    });
  }, 60_000);

  it("con 20 mensajes de la clienta en la ventana, el siguiente da CHAT_ESPERA y el contador queda guardado; la tienda no tiene límite", async () => {
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      await c.query(
        `insert into public.rate_limits (clave, ventana_inicio, conteo)
         values ('chat:' || $1, to_timestamp(floor(extract(epoch from now()) / 600) * 600), 20)
         on conflict (clave, ventana_inicio) do update set conteo = 20`,
        [conv],
      );
      expect(await registrar(c, { conv, autor: "clienta" })).toEqual({ ok: false, error: "CHAT_ESPERA" });
      const {
        rows: [r],
      } = await c.query<{ conteo: number }>("select conteo from public.rate_limits where clave = 'chat:' || $1", [
        conv,
      ]);
      expect(r.conteo).toBe(21);
      expect((await registrar(c, { conv, autor: "tienda" })).ok).toBe(true);
      expect(await mensajesDe(conv, c)).toHaveLength(1);
    });
  });

  it("_chat_conversacion_clienta: por sesión, por enlace, CHAT_EN_TU_CUENTA y SIN_ACCESO; crea solo si se pide", async () => {
    const invitada = await pedidoConToken();
    const deAna = await pedidoConToken({ sb: ana.sb });
    await enTransaccion(async (c) => {
      const acceso = async (numero: string | null, token: string | null, uid: string | null, crear: boolean) =>
        (
          await rpcEn<Record<string, unknown>>(c, "postgres", "_chat_conversacion_clienta", {
            p_numero: numero,
            p_token: token,
            p_auth_uid: uid,
            p_crear: crear,
          })
        ).data;
      const SIN_ACCESO = { ok: false, error: "SIN_ACCESO" };
      expect(await acceso(null, null, ana.userId, false)).toEqual({
        ok: true,
        conversacion_id: null,
        cliente_id: ana.clienteId,
        pedido_id: null,
        acceso_id: null,
      });
      const creada = (await acceso(null, null, ana.userId, true))!.conversacion_id;
      expect(creada).toEqual(expect.any(String));
      expect((await acceso(null, null, ana.userId, true))!.conversacion_id).toBe(creada);
      expect(await acceso(null, null, null, true)).toEqual(SIN_ACCESO);
      expect(await acceso(null, null, randomUUID(), true)).toEqual(SIN_ACCESO);

      const porEnlace = (await acceso(invitada.numero, invitada.token, null, false))!;
      expect(porEnlace).toMatchObject({ ok: true, conversacion_id: null, cliente_id: null, pedido_id: invitada.id });
      expect(porEnlace.acceso_id).toEqual(expect.any(String));
      expect(await acceso(invitada.numero, "skp_otro", null, true)).toEqual(SIN_ACCESO);
      expect(await acceso(invitada.numero, null, ana.userId, true)).toEqual(SIN_ACCESO);

      expect(await acceso(deAna.numero, deAna.token, null, true)).toEqual({ ok: false, error: "CHAT_EN_TU_CUENTA" });
      expect(await acceso(deAna.numero, null, ana.userId, true)).toEqual({ ok: false, error: "CHAT_EN_TU_CUENTA" });
      const {
        rows: [n],
      } = await c.query("select count(*)::int as n from public.conversaciones where pedido_id = $1", [deAna.id]);
      expect(n.n).toBe(0);

      const ninguno = await rpcEn(c, "postgres", "_chat_crear_conversacion", { p_cliente_id: null, p_pedido_id: null });
      expect(ninguno.error).toMatch(/CHAT_NO_EXISTE/);
    });
  }, 90_000);

  it("_chat_fotos_vivas cuenta las mandadas y las pendientes de menos de 24 h; _chat_sin_leer_desde da el primer mensaje del otro lado sin leer", async () => {
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const m1 = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: hace(3) }, c);
      const m2 = await sembrarMensaje({ conversacionId: conv, autor: "tienda", creadoEn: hace(2) }, c);
      const m3 = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: hace(1) }, c);
      await sembrarFoto({ conversacionId: conv, mensajeId: m1, subidaEn: hace(30) }, c); // mandada: cuenta
      await sembrarFoto({ conversacionId: conv, subidaPor: "tienda" }, c); // autorizada: cuenta
      await sembrarFoto({ conversacionId: conv, confirmada: true }, c); // confirmada: cuenta
      await sembrarFoto({ conversacionId: conv, confirmada: true, subidaEn: hace(25) }, c); // vieja sin mandar: no
      const {
        rows: [vivas],
      } = await c.query<{ n: number }>("select public._chat_fotos_vivas($1) as n", [conv]);
      expect(vivas.n).toBe(3);
      const desde = async (autor: string, hasta: number) =>
        (
          await c.query<{ d: string | null }>(
            "select to_jsonb(public._chat_sin_leer_desde($1, $2, $3)) #>> '{}' as d",
            [conv, autor, hasta],
          )
        ).rows[0].d;
      expect(new Date((await desde("clienta", 0))!).getTime()).toBe(hace(3).getTime());
      expect(new Date((await desde("clienta", m1))!).getTime()).toBe(hace(1).getTime());
      expect(await desde("clienta", m3)).toBeNull();
      expect(new Date((await desde("tienda", m1))!).getTime()).toBe(hace(2).getTime());
      expect(await desde("tienda", m2)).toBeNull();
    });
  });
});
```

En `saskesita/tests/unit/errores-codigos.test.ts`, debajo de `  "MENSAJE_INMUTABLE",` y antes del `];`, el renglón:

```ts
  "CHAT_ESPERA", "CHAT_MENSAJE_VACIO", "CHAT_TEXTO_LARGO", "CHAT_FOTOS_MAXIMO", "CHAT_FOTO_VENCIDA", "CHAT_NO_EXISTE", "CHAT_EN_TU_CUENTA",
```

- [ ] **Step 6: Correrlas y verlas fallar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project unit tests/unit/errores-codigos.test.ts
# Esperado: FAIL en «traduce cada código del contrato a un mensaje propio» (faltan los 7 CHAT_ en codigos.ts).
npx vitest run --project integracion tests/integracion/chat.test.ts
# Esperado: las 6 de P1·T1 PASS; las 9 de P1·T2 FAIL: function public._chat_registrar_mensaje(...) does not exist
# (o _chat_conversacion_clienta, _chat_fotos_vivas, _chat_crear_conversacion).
```

- [ ] **Step 7: Escribir §3 en la migración y aplicarla dos veces**

En `saskesita/supabase/migrations/0053_chat.sql`, inmediatamente antes de la línea `-- ── Cierre`, insertar (con una línea en blanco al final, antes de la marca):

```sql
-- ── §3 · Internas del chat
create or replace function public._chat_texto(p_texto text) returns text
  language sql immutable parallel safe set search_path = ''
as $$
  select regexp_replace(
           regexp_replace(replace(coalesce(p_texto, ''), E'\r\n', E'\n'),
                          '[\x01-\x08\x0B-\x1F\x7F-\x9F]', '', 'g'),
           '^[ \t\n\u00A0\u2000-\u200B\u2028\u2029\u202F\u205F\u3000\uFEFF]+|[ \t\n\u00A0\u2000-\u200B\u2028\u2029\u202F\u205F\u3000\uFEFF]+$',
           '', 'g');
$$;
revoke all on function public._chat_texto(text) from public, anon, authenticated, service_role;
comment on function public._chat_texto(text) is
  '0053: normaliza el texto de un mensaje (CRLF, controles y orillas); gemela de normalizarTextoChat.';

create or replace function public._chat_crear_conversacion(p_cliente_id uuid, p_pedido_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  -- Recibe uno de los dos, como el CHECK de la tabla.
  if num_nonnulls(p_cliente_id, p_pedido_id) <> 1 then
    raise exception 'CHAT_NO_EXISTE';
  end if;
  -- on conflict: si dos crean a la vez, el segundo espera al primero y usa la misma (7.1).
  if p_cliente_id is not null then
    insert into public.conversaciones (cliente_id) values (p_cliente_id)
    on conflict (cliente_id) do nothing
    returning id into v_id;
    if v_id is null then
      select c.id into v_id from public.conversaciones c where c.cliente_id = p_cliente_id;
    end if;
  else
    insert into public.conversaciones (pedido_id) values (p_pedido_id)
    on conflict (pedido_id) do nothing
    returning id into v_id;
    if v_id is null then
      select c.id into v_id from public.conversaciones c where c.pedido_id = p_pedido_id;
    end if;
  end if;
  return v_id;
end;
$$;
revoke all on function public._chat_crear_conversacion(uuid, uuid) from public, anon, authenticated, service_role;
comment on function public._chat_crear_conversacion(uuid, uuid) is
  '0053: la única que crea conversaciones; la de una cuenta o la de un pedido, sin chocar si dos la crean a la vez.';

create or replace function public._chat_conversacion_clienta(p_numero text, p_token text, p_auth_uid uuid,
                                                             p_crear boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cliente uuid;
  v_pedido  uuid;
  v_acceso  uuid;
  v_conv    uuid;
begin
  if p_numero is null then
    -- La conversación de la cuenta: la fila de clientes de esa sesión.
    if p_auth_uid is not null then
      select cl.id into v_cliente from public.clientes cl where cl.auth_user_id = p_auth_uid limit 1;
    end if;
    if v_cliente is null then
      return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
    end if;
    select c.id into v_conv from public.conversaciones c where c.cliente_id = v_cliente;
  else
    -- La de una invitada: el acceso al pedido (enlace o sesión), y que el pedido no sea de una cuenta.
    select a.pedido_id, a.acceso_id into v_pedido, v_acceso
      from public._acceso_pedido(p_numero, p_token, p_auth_uid) a;
    if v_pedido is null then
      return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
    end if;
    if exists (select 1 from public.pedidos pe where pe.id = v_pedido and pe.cliente_id is not null) then
      return jsonb_build_object('ok', false, 'error', 'CHAT_EN_TU_CUENTA');
    end if;
    select c.id into v_conv from public.conversaciones c where c.pedido_id = v_pedido;
  end if;
  if v_conv is null and p_crear then
    v_conv := public._chat_crear_conversacion(v_cliente, v_pedido);
  end if;
  return jsonb_build_object('ok', true, 'conversacion_id', v_conv, 'cliente_id', v_cliente,
                            'pedido_id', v_pedido, 'acceso_id', v_acceso);
end;
$$;
revoke all on function public._chat_conversacion_clienta(text, text, uuid, boolean)
  from public, anon, authenticated, service_role;
comment on function public._chat_conversacion_clienta(text, text, uuid, boolean) is
  '0053: resuelve el acceso de la clienta (cuenta por sesión o pedido de invitada) y, si se pide, crea su conversación.';

create or replace function public._chat_fotos_vivas(p_conversacion_id uuid) returns integer
  language sql stable security definer set search_path = ''
as $$
  select count(*)::int from public.mensajes_fotos f
   where f.conversacion_id = p_conversacion_id
     and (f.mensaje_id is not null or f.subida_en >= now() - interval '24 hours');
$$;
revoke all on function public._chat_fotos_vivas(uuid) from public, anon, authenticated, service_role;
comment on function public._chat_fotos_vivas(uuid) is
  '0053: fotos vivas de una conversación: las de sus mensajes más las pendientes de menos de 24 h, de los dos lados.';

create or replace function public._chat_sin_leer_desde(p_conversacion_id uuid, p_autor text, p_leido_hasta bigint)
returns timestamptz
  language sql stable security definer set search_path = ''
as $$
  select m.creado_en from public.mensajes m
   where m.conversacion_id = p_conversacion_id and m.autor = p_autor and m.id > p_leido_hasta
   order by m.id limit 1;
$$;
revoke all on function public._chat_sin_leer_desde(uuid, text, bigint) from public, anon, authenticated, service_role;
comment on function public._chat_sin_leer_desde(uuid, text, bigint) is
  '0053: el creado_en del primer mensaje de p_autor después de p_leido_hasta, o nulo (regla de lo leído, 6.2).';

create or replace function public._chat_registrar_mensaje(p_conversacion_id uuid, p_autor text, p_personal_id uuid,
                                                          p_acceso_id uuid, p_pedido_id uuid, p_texto text,
                                                          p_fotos uuid[], p_visto_hasta bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c       public.conversaciones%rowtype;
  v_texto   text;
  v_fotos   uuid[] := coalesce(p_fotos, '{}'::uuid[]);
  v_n       integer := coalesce(cardinality(p_fotos), 0);
  v_validas integer;
  v_max     bigint;
  v_leyo    bigint;
  v_id      bigint;
begin
  -- 1. Bloquea la conversación, en una sentencia aparte (6.2, «Candados»).
  select c.* into v_c from public.conversaciones c where c.id = p_conversacion_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'CHAT_NO_EXISTE');
  end if;

  -- 2 a 4. El texto ya normalizado: largo, fotos y vacío.
  v_texto := public._chat_texto(p_texto);
  if char_length(v_texto) > 2000 then
    return jsonb_build_object('ok', false, 'error', 'CHAT_TEXTO_LARGO');
  end if;
  if v_n > 3 then
    return jsonb_build_object('ok', false, 'error', 'CHAT_FOTOS_MAXIMO');
  end if;
  if v_texto = '' and v_n = 0 then
    return jsonb_build_object('ok', false, 'error', 'CHAT_MENSAJE_VACIO');
  end if;

  -- 5. Las fotos: pendientes, confirmadas, de esta conversación, de este lado y de menos de 24 h.
  --    Una nula o repetida no sirve. Todo o nada.
  if v_n > 0 then
    if (select count(distinct x) from unnest(v_fotos) x) <> v_n then
      return jsonb_build_object('ok', false, 'error', 'CHAT_FOTO_VENCIDA');
    end if;
    select count(*) into v_validas
      from (select f.id
              from public.mensajes_fotos f
             where f.id = any(v_fotos)
               and f.conversacion_id = p_conversacion_id
               and f.subida_por = p_autor
               and f.mensaje_id is null
               and f.sha256 is not null
               and f.subida_en >= now() - interval '24 hours'
               for update) s;
    if v_validas <> v_n then
      return jsonb_build_object('ok', false, 'error', 'CHAT_FOTO_VENCIDA');
    end if;
  end if;

  -- 6. El límite de la clienta: 20 cada 10 minutos por conversación. Se regresa, no se lanza:
  --    el contador de consumir_rate_limit queda guardado.
  if p_autor = 'clienta' and not public.consumir_rate_limit('chat:' || p_conversacion_id, 20, 600) then
    return jsonb_build_object('ok', false, 'error', 'CHAT_ESPERA');
  end if;

  -- 7. El mensaje y sus fotos. El id máximo de antes es el tope de lo leído del que manda.
  select max(m.id) into v_max from public.mensajes m where m.conversacion_id = p_conversacion_id;
  insert into public.mensajes (conversacion_id, autor, personal_id, acceso_id, pedido_id, texto)
  values (p_conversacion_id, p_autor, p_personal_id, p_acceso_id, p_pedido_id, v_texto)
  returning id into v_id;
  if v_n > 0 then
    update public.mensajes_fotos f set mensaje_id = v_id where f.id = any(v_fotos);
    get diagnostics v_validas = row_count;
    if v_validas <> v_n then
      raise exception 'CHAT_FOTO_VENCIDA';
    end if;
  end if;

  -- 8. Las marcas de 6.2 y, si empieza una ronda del otro lado, su aviso (sección 9).
  if p_autor = 'clienta' then
    v_leyo := greatest(v_c.clienta_leyo_hasta, least(coalesce(p_visto_hasta, 0), coalesce(v_max, 0)));
    update public.conversaciones c
       set esperando_desde = coalesce(c.esperando_desde, now()),
           estado = 'abierta',
           resuelta_en = null,
           resuelta_por = null,
           clienta_leyo_hasta = v_leyo,
           clienta_sin_leer_desde = public._chat_sin_leer_desde(c.id, 'tienda', v_leyo),
           tienda_sin_leer_desde = coalesce(c.tienda_sin_leer_desde, now()),
           ultimo_mensaje_en = now(),
           ultimo_autor = 'clienta'
     where c.id = p_conversacion_id;
    if v_c.tienda_sin_leer_desde is null then
      perform public._encolar_aviso(coalesce(v_c.pedido_id, p_pedido_id), 'tienda_mensaje_nuevo', 'tienda',
                                    jsonb_build_object('conversacion_id', v_c.id, 'mensaje_id', v_id),
                                    'chat:tienda:' || v_id, now() + interval '7 days', now() + interval '15 minutes');
    end if;
  else
    v_leyo := greatest(v_c.tienda_leyo_hasta, least(coalesce(p_visto_hasta, 0), coalesce(v_max, 0)));
    update public.conversaciones c
       set esperando_desde = null,
           tienda_leyo_hasta = v_leyo,
           tienda_sin_leer_desde = public._chat_sin_leer_desde(c.id, 'clienta', v_leyo),
           clienta_sin_leer_desde = coalesce(c.clienta_sin_leer_desde, now()),
           ultimo_mensaje_en = now(),
           ultimo_autor = 'tienda'
     where c.id = p_conversacion_id;
    if v_c.clienta_sin_leer_desde is null then
      perform public._encolar_aviso(v_c.pedido_id, 'te_contestamos', 'clienta',
                                    jsonb_build_object('conversacion_id', v_c.id, 'mensaje_id', v_id),
                                    'chat:clienta:' || v_id, now() + interval '7 days', now() + interval '15 minutes');
    end if;
  end if;

  return jsonb_build_object('ok', true, 'mensaje_id', v_id);
end;
$$;
revoke all on function public._chat_registrar_mensaje(uuid, text, uuid, uuid, uuid, text, uuid[], bigint)
  from public, anon, authenticated, service_role;
comment on function public._chat_registrar_mensaje(uuid, text, uuid, uuid, uuid, text, uuid[], bigint) is
  '0053: registra un mensaje de la clienta o de la tienda: texto, fotos, límite, marcas de la ronda y aviso al otro lado.';

```

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql
# Esperado, las dos veces: sin ERROR, termina en NOTIFY y COMMIT.
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select p.proname, p.prosecdef, p.provolatile, has_function_privilege('service_role', p.oid, 'execute'), has_function_privilege('authenticated', p.oid, 'execute') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like '\_chat\_%' order by 1"
# Esperado:
# _chat_conversacion_clienta|t|v|f|f
# _chat_crear_conversacion|t|v|f|f
# _chat_fotos_vivas|t|s|f|f
# _chat_registrar_mensaje|t|v|f|f
# _chat_sin_leer_desde|t|s|f|f
# _chat_texto|f|i|f|f
```

- [ ] **Step 8: Los tipos de las internas y los siete códigos**

En `saskesita/src/types/supabase.ts`, inmediatamente antes de la línea que empieza con `      _clabe_valida:`, agregar:

```ts
      _chat_conversacion_clienta: {
        Args: {
          p_auth_uid: string
          p_crear: boolean
          p_numero: string
          p_token: string
        }
        Returns: Json
      }
      _chat_crear_conversacion: {
        Args: { p_cliente_id: string; p_pedido_id: string }
        Returns: string
      }
      _chat_fotos_vivas: { Args: { p_conversacion_id: string }; Returns: number }
      _chat_registrar_mensaje: {
        Args: {
          p_acceso_id: string
          p_autor: string
          p_conversacion_id: string
          p_fotos: string[]
          p_pedido_id: string
          p_personal_id: string
          p_texto: string
          p_visto_hasta: number
        }
        Returns: Json
      }
      _chat_sin_leer_desde: {
        Args: {
          p_autor: string
          p_conversacion_id: string
          p_leido_hasta: number
        }
        Returns: string
      }
      _chat_texto: { Args: { p_texto: string }; Returns: string }
```

Comparar con `gen types` (G7), sin tocar el repo:

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
npx supabase gen types typescript --local > /private/tmp/claude-503/s/627131783102/scratchpad/tipos-p1t2.ts
diff <(grep -A 30 "^      _chat_conversacion_clienta:" /private/tmp/claude-503/s/627131783102/scratchpad/tipos-p1t2.ts | sed '/^      _clabe_valida:/,$d') \
     <(grep -A 30 "^      _chat_conversacion_clienta:" src/types/supabase.ts | sed '/^      _clabe_valida:/,$d') && echo "internas iguales"
# Esperado: internas iguales. Si no, se copia la forma de gen types (los saltos de línea de prettier).
```

En `saskesita/src/lib/errores/codigos.ts`, debajo de `  MENSAJE_INMUTABLE: "Los mensajes no se pueden cambiar.",` y antes de `} as const satisfies Record<string, string>;`, agregar:

```ts
  CHAT_ESPERA: "Espera unos minutos antes de mandar otro mensaje.",
  CHAT_MENSAJE_VACIO: "Escribe un mensaje o agrega una foto.",
  CHAT_TEXTO_LARGO: "Tu mensaje pasa de 2,000 caracteres. Acórtalo o mándalo en dos partes.",
  CHAT_FOTOS_MAXIMO: "Puedes mandar hasta 3 fotos por mensaje.",
  CHAT_FOTO_VENCIDA: "No pudimos adjuntar tus fotos. Quítalas y vuelve a agregarlas.",
  CHAT_NO_EXISTE: "Esa conversación ya no existe. Recarga la página.",
  CHAT_EN_TU_CUENTA: "Este pedido es de una cuenta: escríbenos desde Mi cuenta → Mensajes.",
```

- [ ] **Step 9: Correr todo y verlo pasar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project unit tests/unit/chat-reglas.test.ts tests/unit/errores-codigos.test.ts tests/unit/errores-codigos-sql.test.ts
# Esperado: PASS.
npx vitest run --project integracion tests/integracion/chat.test.ts tests/integracion/chat-texto-gemela.test.ts
# Esperado: PASS (15 en chat.test.ts y 3 en chat-texto-gemela.test.ts).
npx vitest run --project rls tests/rls/chat.test.ts tests/rls/funciones-servidor.test.ts
# Esperado: PASS (las internas nuevas empiezan con «_»: ni anon ni authenticated las ejecutan).
npx tsc --noEmit
# Esperado: sin errores.
npx eslint src/lib/chat/reglas.ts src/lib/chat/tipos.ts tests/unit/chat-reglas.test.ts tests/integracion/chat-texto-gemela.test.ts tests/integracion/chat.test.ts tests/helpers/chat.ts src/lib/errores/codigos.ts tests/unit/errores-codigos.test.ts
# Esperado: sin errores.
```

- [ ] **Step 10: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/supabase/migrations/0053_chat.sql saskesita/src/types/supabase.ts \
  saskesita/src/lib/errores/codigos.ts saskesita/tests/unit/errores-codigos.test.ts \
  saskesita/src/lib/chat/reglas.ts saskesita/src/lib/chat/tipos.ts \
  saskesita/tests/unit/chat-reglas.test.ts saskesita/tests/integracion/chat-texto-gemela.test.ts \
  saskesita/tests/integracion/chat.test.ts saskesita/tests/helpers/chat.ts
git commit -m "$(cat <<'EOF'
feat(0053): internas del chat, rondas y reglas puras

§3 de la 0053: _chat_texto (gemela de normalizarTextoChat),
_chat_crear_conversacion, _chat_conversacion_clienta, _chat_fotos_vivas,
_chat_sin_leer_desde y _chat_registrar_mensaje, que bloquea la
conversación, revisa texto, fotos y límite, mueve las marcas de la ronda
y encola el aviso al otro lado. Suma reglas.ts, tipos.ts, siete códigos,
sus tipos y las pruebas de rondas, leído, texto, fotos y avisos.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

### Task 3: Las seis de la clienta (§4), con los límites, el tope de 50 y la cuota diaria

**Files:**
- Create: `saskesita/tests/integracion/chat-limites.test.ts`
- Modify: `saskesita/supabase/migrations/0053_chat.sql` (§4, inmediatamente antes de la línea `-- ── Cierre`)
- Modify: `saskesita/src/types/supabase.ts` (antes de `      autorizar_subida_comprobante:`, `      es_admin:`, `      iniciar_plazo_liquidacion:`, `      marcar_preventa_lista:`, `      mi_pedido:` y `      registrar_llegada: {`)
- Modify: `saskesita/src/lib/errores/codigos.ts` (debajo de `  CHAT_EN_TU_CUENTA: …`, antes de `} as const satisfies Record<string, string>;`)
- Modify: `saskesita/tests/unit/errores-codigos.test.ts` (renglón nuevo antes del `];` de `DEL_CONTRATO`)
- Modify: `saskesita/tests/integracion/chat.test.ts` (imports y un `describe` al final)
- Modify: `saskesita/tests/rls/chat.test.ts` (una constante y un `describe` al final)
- Modify: `saskesita/tests/helpers/chat.ts` (`accesoChat`, `subirFotoClienta` y su ayudante `llamarChat`, al final)

**Interfaces:**
- Consumes: `_chat_conversacion_clienta`, `_chat_registrar_mensaje`, `_chat_fotos_vivas` y `_chat_sin_leer_desde` (P1·T2); `_solo_servidor`, `_config` y `consumir_rate_limit` (0036/0029); `rpcEn`, `encenderEn`, `subirAlDeposito`, `bytesFoto`, `sembrar*` (P1·T1 y T2).
- Produces: las funciones 8 a 13 de 5.2 con el `jsonb` de 5.3; los tipos de 5.8 de esas seis; los códigos `CHAT_FOTOS_TOPE`, `CHAT_FOTO_INVALIDA`, `CHAT_CUOTA_DIARIA`, `CHAT_PEDIDO_AJENO` y `CHAT_NO_DISPONIBLE`; `accesoChat` y `subirFotoClienta` (5.12), que usan P3 y P4.

- [ ] **Step 1: Los ayudantes de la clienta**

Al final de `saskesita/tests/helpers/chat.ts` se agrega:

```ts

// P1·T3
export function accesoChat(o: { numero: string | null; token?: string | null; authUid?: string | null }): {
  p_numero: string | null;
  p_token: string | null;
  p_auth_uid: string | null;
} {
  return { p_numero: o.numero, p_token: o.token ?? null, p_auth_uid: o.authUid ?? null };
}

type RpcSinTipos = {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

/** `fn` dentro de `c` (con `rpcEn`) o, sin `c`, por la API con `sb`. Un error de Postgres lanza. */
async function llamarChat<T>(
  c: Client | undefined,
  quien: QuienLlama,
  sb: unknown,
  fn: string,
  args: Record<string, unknown>,
): Promise<T> {
  if (c) {
    const r = await rpcEn<T>(c, quien, fn, args);
    if (r.error) throw new Error(`${fn}: ${r.error}`);
    return r.data as T;
  }
  const r = await (sb as RpcSinTipos).rpc(fn, args);
  if (r.error) throw new Error(`${fn}: ${r.error.message}`);
  return r.data as T;
}

/**
 * autorizar_foto_clienta → sube con el service role → registrar_foto_clienta. Con `c`, las dos
 * funciones corren en esa transacción (la tienda encendida con `encenderEn`) y solo el archivo
 * queda fuera de ella; sin `c`, van por la API del service role. El archivo se anota para
 * `borrarFotosChatDePrueba`.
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
): Promise<{ fotoId: string; ruta: string; sha256: string }> {
  const mime = o.mime ?? "image/jpeg";
  const bytes = o.bytes ?? bytesFoto(mime);
  const acceso = accesoChat(o);
  const a = await llamarChat<{ ok: boolean; ruta?: string; error?: string }>(
    c,
    "servidor",
    admin(),
    "autorizar_foto_clienta",
    { ...acceso, p_mime: mime, p_tamano: bytes.length },
  );
  if (!a.ok || !a.ruta) throw new Error(`autorizar_foto_clienta: ${a.error}`);
  await subirAlDeposito(a.ruta, bytes, mime);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const r = await llamarChat<{ ok: boolean; foto_id?: string; error?: string }>(
    c,
    "servidor",
    admin(),
    "registrar_foto_clienta",
    { ...acceso, p_ruta: a.ruta, p_sha256: sha256 },
  );
  if (!r.ok || !r.foto_id) throw new Error(`registrar_foto_clienta: ${r.error}`);
  return { fotoId: r.foto_id, ruta: a.ruta, sha256 };
}
```

- [ ] **Step 2: Las pruebas de las seis que fallan**

En `saskesita/tests/integracion/chat.test.ts`, el bloque de imports (desde la primera línea `import` hasta `import { limpiarTodo } from "../helpers/siembra";`) queda así:

```ts
import { createHash, randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RUTA_FOTO } from "@/lib/chat/reglas";
import {
  accesoChat,
  avisosChat,
  borrarFotosChatDePrueba,
  bytesFoto,
  conversacion,
  encenderEn,
  fijarMarcas,
  mensajesDe,
  rpcEn,
  sembrarConversacion,
  sembrarFoto,
  sembrarMensaje,
  subirAlDeposito,
  subirFotoClienta,
} from "../helpers/chat";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";
import { consultaPg, enTransaccion, errorSql, pedidoConToken } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";
```

(`Client` pasa de `import type` a import de valor: la prueba de las dos conexiones crea sus propios `new Client(...)`.)

y al final del archivo se agrega:

```ts

type Resp = { ok: boolean; error?: string; [llave: string]: unknown };

describe.skipIf(!HAY_DB)("0053 · las seis de la clienta (P1·T3)", () => {
  let ana: UsuarioPrueba;
  let bea: UsuarioPrueba;
  let jefa: UsuarioPrueba;
  let jefaId = "";
  const AHORA = Date.now();
  const hace = (horas: number) => new Date(AHORA - horas * 3_600_000);
  const SIN_ACCESO = { ok: false, error: "SIN_ACCESO" };
  const VENCIDA = { ok: false, error: "CHAT_FOTO_VENCIDA" };
  const INVALIDA = { ok: false, error: "CHAT_FOTO_INVALIDA" };
  const AJENO = { ok: false, error: "CHAT_PEDIDO_AJENO" };

  beforeAll(async () => {
    [ana, bea, jefa] = await Promise.all([crearUsuario(), crearUsuario(), crearAdmin()]);
    const [j] = await consultaPg<{ id: string }>("select id from public.usuarios_admin where auth_user_id = $1", [
      jefa.userId,
    ]);
    jefaId = j.id;
  }, 60_000);

  afterAll(async () => {
    await borrarFotosChatDePrueba();
    await limpiarTodo();
  }, 120_000);

  const deAna = () => accesoChat({ numero: null, authUid: ana.userId });
  /** Una de las seis como la tienda web (service role), dentro de `c`. */
  async function llamar(c: Client, fn: string, args: Record<string, unknown>): Promise<Resp> {
    const r = await rpcEn<Resp>(c, "servidor", fn, args);
    if (r.error) throw new Error(r.error);
    return r.data!;
  }
  const enviarComo = (c: Client, acceso: Record<string, unknown>, pedido: string | null, texto: string, fotos: string[] = []) =>
    llamar(c, "enviar_mensaje_clienta", { ...acceso, p_pedido_numero: pedido, p_texto: texto, p_fotos: fotos, p_visto_hasta: 0 });
  const convDeAna = async (c: Client) =>
    (await c.query<{ id: string }>("select id from public.conversaciones where cliente_id = $1", [ana.clienteId]))
      .rows[0]?.id ?? null;

  it("con la tienda apagada, las seis responden CHAT_NO_DISPONIBLE por la API y no crean nada", async () => {
    const acceso = deAna();
    const respuestas = await Promise.all([
      admin().rpc("mensajes_clienta", acceso),
      admin().rpc("enviar_mensaje_clienta", {
        ...acceso,
        p_pedido_numero: null,
        p_texto: "Hola",
        p_fotos: [],
        p_visto_hasta: 0,
      }),
      admin().rpc("autorizar_foto_clienta", { ...acceso, p_mime: "image/jpeg", p_tamano: 100 }),
      admin().rpc("registrar_foto_clienta", { ...acceso, p_ruta: "x", p_sha256: "0".repeat(64) }),
      admin().rpc("marcar_leida_clienta", { ...acceso, p_hasta_id: 1 }),
      admin().rpc("foto_clienta", { ...acceso, p_foto_id: randomUUID() }),
    ]);
    for (const r of respuestas) {
      expect(r.error, r.error?.message).toBeNull();
      expect(r.data).toEqual({ ok: false, error: "CHAT_NO_DISPONIBLE" });
    }
    const [n] = await consultaPg<{ n: number }>(
      "select count(*)::int as n from public.conversaciones where cliente_id = $1",
      [ana.clienteId],
    );
    expect(n.n).toBe(0);
  }, 60_000);

  it("mensajes_clienta sin conversación no la crea; SIN_ACCESO y CHAT_EN_TU_CUENTA se regresan tal cual", async () => {
    const invitada = await pedidoConToken();
    const deBea = await pedidoConToken({ sb: bea.sb });
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const vacia = { ok: true, conversacion: null, mensajes: [], hay_anteriores: false };
      expect(await llamar(c, "mensajes_clienta", deAna())).toEqual(vacia);
      expect(await llamar(c, "mensajes_clienta", accesoChat({ numero: invitada.numero, token: invitada.token }))).toEqual(
        vacia,
      );
      expect(await llamar(c, "mensajes_clienta", accesoChat({ numero: invitada.numero, token: "skp_otro" }))).toEqual(
        SIN_ACCESO,
      );
      expect(await llamar(c, "mensajes_clienta", accesoChat({ numero: null }))).toEqual(SIN_ACCESO);
      expect(await llamar(c, "mensajes_clienta", accesoChat({ numero: deBea.numero, token: deBea.token }))).toEqual({
        ok: false,
        error: "CHAT_EN_TU_CUENTA",
      });
      const {
        rows: [n],
      } = await c.query("select count(*)::int as n from public.conversaciones where cliente_id = $1 or pedido_id = $2", [
        ana.clienteId,
        invitada.id,
      ]);
      expect(n.n).toBe(0);
    });
  }, 90_000);

  it("la clienta con cuenta escribe: nace su conversación, marca solo pedidos suyos y lee la firma de la tienda sin el personal", async () => {
    const suyo = await pedidoConToken({ sb: ana.sb });
    const borrado = await pedidoConToken({ sb: ana.sb });
    const ajeno = await pedidoConToken({ sb: bea.sb });
    const invitada = await pedidoConToken();
    await enTransaccion(async (c) => {
      await encenderEn(c);
      await c.query("update public.pedidos set eliminado_en = now() where id = $1", [borrado.id]);
      for (const otro of [ajeno.numero, invitada.numero, borrado.numero, "SK-99999999"]) {
        expect(await enviarComo(c, deAna(), otro, "Hola"), otro).toEqual(AJENO);
      }
      const m1 = (await enviarComo(c, deAna(), suyo.numero, "¿Ya salió mi pedido?")).mensaje_id as number;
      const m2 = (await enviarComo(c, deAna(), "", "Y otra cosa")).mensaje_id as number;
      const conv = (await convDeAna(c))!;
      const f = await sembrarFoto({ conversacionId: conv, subidaPor: "tienda", confirmada: true }, c);
      const r3 = await rpcEn<{ ok: boolean; mensaje_id: number }>(c, "postgres", "_chat_registrar_mensaje", {
        p_conversacion_id: conv,
        p_autor: "tienda",
        p_personal_id: jefaId,
        p_acceso_id: null,
        p_pedido_id: null,
        p_texto: "Sale mañana",
        p_fotos: [f.id],
        p_visto_hasta: m2,
      });
      const m3 = r3.data!.mensaje_id;
      expect(await llamar(c, "mensajes_clienta", deAna())).toEqual({
        ok: true,
        conversacion: { id: conv, estado: "abierta", sin_leer: 1, fotos_usadas: 1, clienta_escribio: true },
        mensajes: [
          {
            id: m1,
            autor: "clienta",
            firma: null,
            texto: "¿Ya salió mi pedido?",
            creado_en: expect.any(String),
            pedido_numero: suyo.numero,
            fotos: [],
          },
          {
            id: m2,
            autor: "clienta",
            firma: null,
            texto: "Y otra cosa",
            creado_en: expect.any(String),
            pedido_numero: null,
            fotos: [],
          },
          {
            id: m3,
            autor: "tienda",
            firma: "Saskesita",
            texto: "Sale mañana",
            creado_en: expect.any(String),
            pedido_numero: null,
            fotos: [f.id],
          },
        ],
        hay_anteriores: false,
      });
    });
  }, 120_000);

  it("la invitada escribe con su enlace: su conversación es la del pedido, el mensaje guarda el acceso y solo marca su pedido", async () => {
    const p = await pedidoConToken();
    const otro = await pedidoConToken();
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const acceso = accesoChat({ numero: p.numero, token: p.token });
      expect(await enviarComo(c, acceso, otro.numero, "Hola")).toEqual(AJENO);
      const r = await enviarComo(c, acceso, p.numero, "Hola, soy la del pedido");
      expect(r).toEqual({ ok: true, mensaje_id: expect.any(Number) });
      const {
        rows: [m],
      } = await c.query(
        `select cv.pedido_id as conv_pedido, cv.cliente_id as conv_cliente, m.pedido_id,
                m.acceso_id is not null as con_acceso, m.personal_id
           from public.mensajes m join public.conversaciones cv on cv.id = m.conversacion_id
          where m.id = $1`,
        [r.mensaje_id],
      );
      expect(m).toEqual({ conv_pedido: p.id, conv_cliente: null, pedido_id: p.id, con_acceso: true, personal_id: null });
      const leidos = await llamar(c, "mensajes_clienta", acceso);
      expect((leidos.mensajes as { pedido_numero: string }[]).map((x) => x.pedido_numero)).toEqual([p.numero]);
    });
  }, 90_000);

  it("fotos de la clienta: sin conversación da CHAT_FOTO_VENCIDA; autorizar revisa tipo y tamaño, crea la conversación y da la ruta; se registra y se manda", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      await c.query("delete from public.rate_limits where clave = 'chat_fotos:global'");
      expect(await enviarComo(c, deAna(), null, "", [randomUUID()])).toEqual(VENCIDA);
      const malas: [string | null, number | null][] = [
        ["image/gif", 100],
        ["application/pdf", 100],
        [null, 100],
        ["image/jpeg", 0],
        ["image/jpeg", 5_242_881],
        ["image/jpeg", null],
      ];
      for (const [mime, tamano] of malas) {
        expect(await llamar(c, "autorizar_foto_clienta", { ...deAna(), p_mime: mime, p_tamano: tamano })).toEqual(
          INVALIDA,
        );
      }
      expect(await convDeAna(c)).toBeNull();
      const foto = await subirFotoClienta({ numero: null, authUid: ana.userId, mime: "image/png" }, c);
      const conv = (await convDeAna(c))!;
      expect(foto.ruta).toMatch(RUTA_FOTO);
      expect(foto.ruta.startsWith(`${conv}/`)).toBe(true);
      expect(foto.ruta.endsWith(".png")).toBe(true);
      const {
        rows: [f],
      } = await c.query(
        "select sha256, tamano_bytes, mime, subida_por, mensaje_id, personal_id from public.mensajes_fotos where id = $1",
        [foto.fotoId],
      );
      expect(f).toEqual({
        sha256: foto.sha256,
        tamano_bytes: 24,
        mime: "image/png",
        subida_por: "clienta",
        mensaje_id: null,
        personal_id: null,
      });
      expect(await llamar(c, "foto_clienta", { ...deAna(), p_foto_id: foto.fotoId })).toEqual({
        ok: true,
        ruta: foto.ruta,
      });
      expect((await enviarComo(c, deAna(), null, "", [foto.fotoId])).ok).toBe(true);
      // Ya mandada: no se vuelve a registrar.
      expect(
        await llamar(c, "registrar_foto_clienta", { ...deAna(), p_ruta: foto.ruta, p_sha256: foto.sha256 }),
      ).toEqual(VENCIDA);
    });
  }, 90_000);

  it("registrar_foto_clienta: sha256 mal formado o sin objeto da CHAT_FOTO_INVALIDA; otra conversación, otra ruta o más de 24 h, CHAT_FOTO_VENCIDA", async () => {
    const p = await pedidoConToken();
    await enTransaccion(async (c) => {
      await encenderEn(c);
      await c.query("delete from public.rate_limits where clave = 'chat_fotos:global'");
      const bytes = bytesFoto("image/jpeg");
      const sha = createHash("sha256").update(bytes).digest("hex");
      expect(await llamar(c, "registrar_foto_clienta", { ...deAna(), p_ruta: "x", p_sha256: sha })).toEqual(VENCIDA);
      const a = await llamar(c, "autorizar_foto_clienta", { ...deAna(), p_mime: "image/jpeg", p_tamano: 1000 });
      const ruta = a.ruta as string;
      const conv = (await convDeAna(c))!;
      const registrar = (acceso: Record<string, unknown>, r: string, s: string | null) =>
        llamar(c, "registrar_foto_clienta", { ...acceso, p_ruta: r, p_sha256: s });
      for (const malo of ["", "A".repeat(64), "a".repeat(63), null]) {
        expect(await registrar(deAna(), ruta, malo)).toEqual(INVALIDA);
      }
      // Sin el archivo en el depósito.
      expect(await registrar(deAna(), ruta, sha)).toEqual(INVALIDA);
      // El archivo con otro tipo que el autorizado.
      await subirAlDeposito(ruta, bytesFoto("image/png"), "image/png");
      expect(await registrar(deAna(), ruta, sha)).toEqual(INVALIDA);
      // De otra conversación (la invitada ya tiene la suya) o una ruta que no se autorizó.
      const deInvitada = accesoChat({ numero: p.numero, token: p.token });
      expect((await enviarComo(c, deInvitada, null, "Hola")).ok).toBe(true);
      expect(await registrar(deInvitada, ruta, sha)).toEqual(VENCIDA);
      expect(await registrar(deAna(), `${conv}/${randomUUID()}.jpg`, sha)).toEqual(VENCIDA);
      // Más de 24 h.
      await c.query("update public.mensajes_fotos set subida_en = now() - interval '25 hours' where ruta = $1", [ruta]);
      expect(await registrar(deAna(), ruta, sha)).toEqual(VENCIDA);
    });
  }, 90_000);

  it("marcar_leida_clienta: sin conversación no hace nada; con ella mueve solo su lado, sin retroceder ni pasar del último", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      expect(await llamar(c, "marcar_leida_clienta", { ...deAna(), p_hasta_id: 5 })).toEqual({ ok: true });
      expect(await convDeAna(c)).toBeNull();
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const t1 = await sembrarMensaje({ conversacionId: conv, autor: "tienda", creadoEn: hace(2) }, c);
      const t2 = await sembrarMensaje({ conversacionId: conv, autor: "tienda", creadoEn: hace(1) }, c);
      await fijarMarcas(conv, { clienta_sin_leer_desde: hace(2) }, c);
      const marcar = (hasta: number | null) => llamar(c, "marcar_leida_clienta", { ...deAna(), p_hasta_id: hasta });
      expect(await marcar(t1)).toEqual({ ok: true });
      let cv = (await conversacion(conv, c))!;
      expect(cv.clienta_leyo_hasta).toBe(t1);
      expect(new Date(cv.clienta_sin_leer_desde!).getTime()).toBe(hace(1).getTime());
      await marcar(0);
      await marcar(null);
      expect((await conversacion(conv, c))!.clienta_leyo_hasta).toBe(t1);
      await marcar(999_999_999_999);
      cv = (await conversacion(conv, c))!;
      expect(cv.clienta_leyo_hasta).toBe(t2);
      expect(cv.clienta_sin_leer_desde).toBeNull();
      expect(cv.tienda_leyo_hasta).toBe(0);
    });
  });

  it("foto_clienta: ve las mandadas de los dos lados y sus pendientes confirmadas; nada más", async () => {
    const p = await pedidoConToken();
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const otra = await sembrarConversacion({ pedidoId: p.id }, c);
      const mt = await sembrarMensaje({ conversacionId: conv, autor: "tienda" }, c);
      const deTienda = await sembrarFoto({ conversacionId: conv, mensajeId: mt, subidaPor: "tienda" }, c);
      const suyaConfirmada = await sembrarFoto({ conversacionId: conv, confirmada: true }, c);
      const suyaSinConfirmar = await sembrarFoto({ conversacionId: conv }, c);
      const tiendaPendiente = await sembrarFoto({ conversacionId: conv, subidaPor: "tienda", confirmada: true }, c);
      const deOtra = await sembrarFoto({ conversacionId: otra, confirmada: true }, c);
      const ver = (acceso: Record<string, unknown>, id: string) => llamar(c, "foto_clienta", { ...acceso, p_foto_id: id });
      expect(await ver(deAna(), deTienda.id)).toEqual({ ok: true, ruta: deTienda.ruta });
      expect(await ver(deAna(), suyaConfirmada.id)).toEqual({ ok: true, ruta: suyaConfirmada.ruta });
      for (const f of [suyaSinConfirmar, tiendaPendiente, deOtra]) {
        expect(await ver(deAna(), f.id)).toEqual(SIN_ACCESO);
      }
      expect(await ver(deAna(), randomUUID())).toEqual(SIN_ACCESO);
      expect(await ver(accesoChat({ numero: p.numero, token: p.token }), deOtra.id)).toEqual({
        ok: true,
        ruta: deOtra.ruta,
      });
    });
  }, 60_000);

  it("mensajes_clienta pagina de 50 en orden ascendente: los más nuevos, antes de un id o desde un id; gana p_desde_id", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      await c.query(
        `insert into public.mensajes (conversacion_id, autor, texto)
         select $1, case when g % 2 = 0 then 'tienda' else 'clienta' end, 'Mensaje ' || g
           from generate_series(1, 120) g`,
        [conv],
      );
      const ids = (
        await c.query<{ id: string }>("select id from public.mensajes where conversacion_id = $1 order by id", [conv])
      ).rows.map((r) => Number(r.id));
      const pagina = async (args: { p_desde_id?: number; p_antes_id?: number }) => {
        const r = await llamar(c, "mensajes_clienta", { ...deAna(), p_desde_id: null, p_antes_id: null, ...args });
        return { ids: (r.mensajes as { id: number }[]).map((m) => m.id), hay: r.hay_anteriores };
      };
      expect(await pagina({})).toEqual({ ids: ids.slice(70), hay: true });
      expect(await pagina({ p_antes_id: ids[70] })).toEqual({ ids: ids.slice(20, 70), hay: true });
      expect(await pagina({ p_antes_id: ids[20] })).toEqual({ ids: ids.slice(0, 20), hay: false });
      expect(await pagina({ p_desde_id: ids[9] })).toEqual({ ids: ids.slice(10, 60), hay: false });
      expect(await pagina({ p_desde_id: ids[109], p_antes_id: ids[5] })).toEqual({ ids: ids.slice(110), hay: false });
      const r = await llamar(c, "mensajes_clienta", deAna());
      expect(r.conversacion).toEqual({ id: conv, estado: "abierta", sin_leer: 60, fotos_usadas: 0, clienta_escribio: true });
    });
  }, 60_000);

  it("una invitada escribe también en un pedido cancelado (ninguna de las seis revisa el estado del pedido)", async () => {
    const p = await pedidoConToken();
    await enTransaccion(async (c) => {
      await encenderEn(c);
      await c.query("update public.pedidos set estado = 'cancelado', cancelado_en = now() where id = $1", [p.id]);
      const acceso = accesoChat({ numero: p.numero, token: p.token });
      const r = await enviarComo(c, acceso, p.numero, "Ya cancelé, ¿me ayudan con el reembolso?");
      expect(r).toEqual({ ok: true, mensaje_id: expect.any(Number) });
      const leidos = await llamar(c, "mensajes_clienta", acceso);
      expect((leidos.mensajes as { id: number; pedido_numero: string | null }[]).map((m) => [m.id, m.pedido_numero])).toEqual(
        [[r.mensaje_id, p.numero]],
      );
    });
  }, 90_000);

  /**
   * Dos conexiones crean a la vez la misma conversación (diseño 7.1 y 15.1): la segunda espera a la
   * primera y, con `on conflict`, usa la misma, sin error. Se comete: lo borra `limpiarTodo`.
   */
  async function crearALaVez(numero: string | null, token: string | null, uid: string | null): Promise<string> {
    const c1 = new Client({ connectionString: DB_URL });
    const c2 = new Client({ connectionString: DB_URL });
    await c1.connect();
    await c2.connect();
    try {
      const crear = (c: Client) =>
        c.query<{ r: { ok: boolean; conversacion_id: string } }>(
          "select public._chat_conversacion_clienta($1, $2, $3, true) as r",
          [numero, token, uid],
        );
      await c1.query("begin");
      await c2.query("begin");
      const primera = (await crear(c1)).rows[0].r;
      expect(primera).toMatchObject({ ok: true, conversacion_id: expect.any(String) });
      const segunda = crear(c2);
      const antes = await Promise.race([
        segunda.then(() => "terminó"),
        new Promise((r) => setTimeout(() => r("esperando"), 500)),
      ]);
      expect(antes).toBe("esperando");
      await c1.query("commit");
      expect((await segunda).rows[0].r).toMatchObject({ ok: true, conversacion_id: primera.conversacion_id });
      await c2.query("commit");
      return primera.conversacion_id;
    } finally {
      await c1.end();
      await c2.end();
    }
  }

  it("dos conexiones crean a la vez la conversación de una cuenta: las dos reciben la misma y ninguna da error", async () => {
    const cami = await crearUsuario();
    await crearALaVez(null, null, cami.userId);
    const [n] = await consultaPg<{ n: number }>(
      "select count(*)::int as n from public.conversaciones where cliente_id = $1",
      [cami.clienteId],
    );
    expect(n.n).toBe(1);
  }, 60_000);

  it("dos conexiones crean a la vez la conversación de un pedido de invitada: las dos reciben la misma", async () => {
    const p = await pedidoConToken();
    await crearALaVez(p.numero, p.token, null);
    const [n] = await consultaPg<{ n: number }>(
      "select count(*)::int as n from public.conversaciones where pedido_id = $1",
      [p.id],
    );
    expect(n.n).toBe(1);
  }, 60_000);
});
```

Crear `saskesita/tests/integracion/chat-limites.test.ts`:

```ts
/**
 * Chat (0053): los límites de la base (diseño 8, 10 y 15.1). Los 20 mensajes cada 10 minutos,
 * las 3 fotos por mensaje, el tope de 50 fotos vivas y la cuota diaria en MB (con el tamaño real
 * de las confirmadas) y en fotos. Las dos conexiones que crean la misma conversación a la vez
 * van en chat.test.ts (contrato 1.1, P1·T3). Lo que necesita la tienda encendida corre en una
 * transacción que se deshace (G6). Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { accesoChat, encenderEn, rpcEn, sembrarConversacion, sembrarFoto, sembrarMensaje } from "../helpers/chat";
import { crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const MB5 = 5_242_880;
const CUOTA_MB = 157_286_400;
type Resp = { ok: boolean; error?: string; ruta?: string; mensaje_id?: number };

describe.skipIf(!HAY_DB)("0053 · límites del chat (P1·T3)", () => {
  let ana: UsuarioPrueba;

  beforeAll(async () => {
    ana = await crearUsuario();
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const deAna = () => accesoChat({ numero: null, authUid: ana.userId });
  async function llamar(c: Client, fn: string, args: Record<string, unknown>): Promise<Resp> {
    const r = await rpcEn<Resp>(c, "servidor", fn, args);
    if (r.error) throw new Error(r.error);
    return r.data!;
  }
  const autorizar = (c: Client) =>
    llamar(c, "autorizar_foto_clienta", { ...deAna(), p_mime: "image/jpeg", p_tamano: 1000 });
  /** Lo que suman hoy (día del Centro) las fotos de las clientas, visto desde `c`. */
  async function sumaDeHoy(c: Client): Promise<number> {
    const {
      rows: [s],
    } = await c.query<{ s: string }>(
      `select coalesce(sum(tamano_bytes), 0)::text as s from public.mensajes_fotos
        where subida_por = 'clienta'
          and subida_en >= (date_trunc('day', now() at time zone 'America/Mexico_City') at time zone 'America/Mexico_City')`,
    );
    return Number(s.s);
  }
  /** `n` fotos autorizadas de 5 MB en `conv`, de `subidaPor`, con la hora de la transacción. */
  async function rellenar(c: Client, conv: string, n: number, subidaPor: "clienta" | "tienda"): Promise<void> {
    await c.query(
      `insert into public.mensajes_fotos (conversacion_id, ruta, mime, tamano_bytes, subida_por)
       select cv.id, cv.id::text || '/' || gen_random_uuid() || '.jpg', 'image/jpeg', ${MB5}, $3
         from public.conversaciones cv, generate_series(1, $2::int)
        where cv.id = $1::uuid`,
      [conv, n, subidaPor],
    );
  }

  it("el mensaje 21 de la clienta en 10 minutos da CHAT_ESPERA y no se guarda; el contador sí", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const enviar = (i: number) =>
        llamar(c, "enviar_mensaje_clienta", {
          ...deAna(),
          p_pedido_numero: null,
          p_texto: `Mensaje ${i}`,
          p_fotos: [],
          p_visto_hasta: 0,
        });
      for (let i = 1; i <= 20; i++) expect((await enviar(i)).ok, `mensaje ${i}`).toBe(true);
      expect(await enviar(21)).toEqual({ ok: false, error: "CHAT_ESPERA" });
      const {
        rows: [r],
      } = await c.query(
        `select (select count(*)::int from public.mensajes m
                   join public.conversaciones cv on cv.id = m.conversacion_id where cv.cliente_id = $1) as mensajes,
                (select rl.conteo from public.rate_limits rl
                   join public.conversaciones cv on rl.clave = 'chat:' || cv.id where cv.cliente_id = $1) as conteo`,
        [ana.clienteId],
      );
      expect(r).toEqual({ mensajes: 20, conteo: 21 });
    });
  }, 60_000);

  it("3 fotos por mensaje: con 4 confirmadas da CHAT_FOTOS_MAXIMO y no pega ninguna; con 3 pasa", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const fotos: string[] = [];
      for (let i = 0; i < 4; i++) fotos.push((await sembrarFoto({ conversacionId: conv, confirmada: true }, c)).id);
      const enviar = (f: string[]) =>
        llamar(c, "enviar_mensaje_clienta", {
          ...deAna(),
          p_pedido_numero: null,
          p_texto: "",
          p_fotos: f,
          p_visto_hasta: 0,
        });
      const pegadas = async () =>
        (
          await c.query<{ n: number }>(
            "select count(*)::int as n from public.mensajes_fotos where conversacion_id = $1 and mensaje_id is not null",
            [conv],
          )
        ).rows[0].n;
      expect(await enviar(fotos)).toEqual({ ok: false, error: "CHAT_FOTOS_MAXIMO" });
      expect(await pegadas()).toBe(0);
      expect((await enviar(fotos.slice(0, 3))).ok).toBe(true);
      expect(await pegadas()).toBe(3);
    });
  });

  it("50 fotos vivas, contando las de la tienda y las mandadas viejas, dan CHAT_FOTOS_TOPE; las pendientes de más de 24 h no cuentan", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      await c.query("delete from public.rate_limits where clave = 'chat_fotos:global'");
      expect(await sumaDeHoy(c), "lo de hoy ya pasa de 145 MB").toBeLessThanOrEqual(CUOTA_MB - MB5);
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const m = await sembrarMensaje({ conversacionId: conv, autor: "clienta" }, c);
      await sembrarFoto({ conversacionId: conv, mensajeId: m, subidaEn: new Date(Date.now() - 40 * 86_400_000) }, c);
      await rellenar(c, conv, 48, "tienda");
      for (let i = 0; i < 3; i++) {
        await sembrarFoto(
          { conversacionId: conv, confirmada: true, subidaEn: new Date(Date.now() - 25 * 3_600_000) },
          c,
        );
      }
      expect(await autorizar(c)).toEqual({
        ok: true,
        ruta: expect.stringMatching(new RegExp(`^${conv}/[0-9a-f-]{36}\\.jpg$`)),
      });
      expect(await autorizar(c)).toEqual({ ok: false, error: "CHAT_FOTOS_TOPE" });
      const {
        rows: [n],
      } = await c.query<{ n: number }>("select public._chat_fotos_vivas($1) as n", [conv]);
      expect(n.n).toBe(50);
    });
  }, 60_000);

  it("cuota en MB: con lo de hoy a menos de 5 MB de 150 MB, la siguiente da CHAT_CUOTA_DIARIA; las de la tienda y las de ayer no cuentan; una confirmada cuenta su tamaño real", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      await c.query("delete from public.rate_limits where clave = 'chat_fotos:global'");
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const n = Math.floor((CUOTA_MB - MB5 - (await sumaDeHoy(c))) / MB5);
      expect(n, "lo de hoy ya pasa de 140 MB").toBeGreaterThanOrEqual(1);
      await rellenar(c, conv, n, "clienta");
      await rellenar(c, conv, 10, "tienda");
      expect((await autorizar(c)).ok).toBe(true);
      expect(await autorizar(c)).toEqual({ ok: false, error: "CHAT_CUOTA_DIARIA" });
      // Una de las de hoy pasa a ayer (un segundo antes de las 00:00 del Centro): deja lugar para una más.
      await c.query(
        `update public.mensajes_fotos
            set subida_en = (date_trunc('day', now() at time zone 'America/Mexico_City') at time zone 'America/Mexico_City')
                            - interval '1 second'
          where id = (select f.id from public.mensajes_fotos f
                       where f.conversacion_id = $1 and f.subida_por = 'clienta' limit 1)`,
        [conv],
      );
      expect((await autorizar(c)).ok).toBe(true);
      // Lleno otra vez. Una foto confirmada cuenta su tamaño real (aquí 1,000 bytes), no 5 MB:
      // con dos de las de hoy confirmadas, cabe otra.
      expect(await autorizar(c)).toEqual({ ok: false, error: "CHAT_CUOTA_DIARIA" });
      await c.query(
        `update public.mensajes_fotos set sha256 = repeat('a', 64), tamano_bytes = 1000
          where id in (select f.id from public.mensajes_fotos f
                        where f.conversacion_id = $1 and f.subida_por = 'clienta' and f.sha256 is null
                          and f.subida_en >= (date_trunc('day', now() at time zone 'America/Mexico_City')
                                              at time zone 'America/Mexico_City')
                        limit 2)`,
        [conv],
      );
      expect((await autorizar(c)).ok).toBe(true);
    });
  }, 60_000);

  it("cuota en fotos: la autorización 201 del día en toda la tienda web da CHAT_CUOTA_DIARIA y no inserta", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      // Que la cuota en MB (paso 5) no responda antes que la de fotos (paso 6) en la autorización 201.
      expect(await sumaDeHoy(c), "lo de hoy ya pasa de 140 MB").toBeLessThanOrEqual(CUOTA_MB - 2 * MB5);
      await c.query(
        `insert into public.rate_limits (clave, ventana_inicio, conteo)
         values ('chat_fotos:global', to_timestamp(floor(extract(epoch from now()) / 86400) * 86400), 199)
         on conflict (clave, ventana_inicio) do update set conteo = 199`,
      );
      expect((await autorizar(c)).ok).toBe(true);
      expect(await autorizar(c)).toEqual({ ok: false, error: "CHAT_CUOTA_DIARIA" });
      const {
        rows: [r],
      } = await c.query(
        `select (select count(*)::int from public.mensajes_fotos f
                   join public.conversaciones cv on cv.id = f.conversacion_id where cv.cliente_id = $1) as fotos,
                (select rl.conteo from public.rate_limits rl
                  where rl.clave = 'chat_fotos:global'
                    and rl.ventana_inicio = to_timestamp(floor(extract(epoch from now()) / 86400) * 86400)) as conteo`,
        [ana.clienteId],
      );
      expect(r).toEqual({ fotos: 1, conteo: 201 });
    });
  }, 60_000);
});
```

En `saskesita/tests/rls/chat.test.ts`, al final del archivo se agrega:

```ts

/** Las seis de la clienta (5.2, 8 a 13), en el orden de la tabla. */
const FUNCIONES_CLIENTA = [
  "public.mensajes_clienta(text,text,uuid,bigint,bigint)",
  "public.enviar_mensaje_clienta(text,text,uuid,text,text,uuid[],bigint)",
  "public.autorizar_foto_clienta(text,text,uuid,text,integer)",
  "public.registrar_foto_clienta(text,text,uuid,text,text)",
  "public.marcar_leida_clienta(text,text,uuid,bigint)",
  "public.foto_clienta(text,text,uuid,uuid)",
];
const ESTABLES = new Set(["public.mensajes_clienta(text,text,uuid,bigint,bigint)", "public.foto_clienta(text,text,uuid,uuid)"]);

interface AtributosFuncion {
  firma: string;
  definer: boolean | null;
  vol: string | null;
  config: string[] | null;
  anon: boolean | null;
  autenticada: boolean | null;
  servidor: boolean | null;
}

/** Atributos y permisos de cada firma, en el orden en que llegan (nulos si la firma no existe). */
async function atributos(firmas: string[]): Promise<AtributosFuncion[]> {
  return consultaPg<AtributosFuncion>(
    `select x.f as firma, p.prosecdef as definer, p.provolatile::text as vol, p.proconfig as config,
            has_function_privilege('anon', p.oid, 'execute') as anon,
            has_function_privilege('authenticated', p.oid, 'execute') as autenticada,
            has_function_privilege('service_role', p.oid, 'execute') as servidor
       from unnest($1::text[]) with ordinality as x(f, o)
       left join pg_proc p on p.oid = to_regprocedure(x.f)
      order by x.o`,
    [firmas],
  );
}

describe.skipIf(!HAY_DB)("RLS · chat (0053): las seis de la clienta (P1·T3)", () => {
  let ana: UsuarioPrueba;

  beforeAll(async () => {
    ana = await crearUsuario();
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("solo el service role las ejecuta; son security definer, con search_path vacío y la volatilidad de 5.2", async () => {
    expect(await atributos(FUNCIONES_CLIENTA)).toEqual(
      FUNCIONES_CLIENTA.map((firma) => ({
        firma,
        definer: true,
        vol: ESTABLES.has(firma) ? "s" : "v",
        config: ['search_path=""'],
        anon: false,
        autenticada: false,
        servidor: true,
      })),
    );
  });

  it("por la API: anon y una clienta con sesión reciben permission denied; el service role, CHAT_NO_DISPONIBLE con la tienda apagada", async () => {
    const args = { p_numero: null, p_token: null, p_auth_uid: ana.userId };
    for (const sb of [anonimo(), ana.sb]) {
      const r = await sb.rpc("mensajes_clienta", args);
      expect(r.error?.message ?? "").toMatch(/permission denied/i);
    }
    const r = await admin().rpc("mensajes_clienta", args);
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toEqual({ ok: false, error: "CHAT_NO_DISPONIBLE" });
  }, 60_000);
});
```

En `saskesita/tests/unit/errores-codigos.test.ts`, debajo del renglón de P1·T2 y antes del `];`, el renglón:

```ts
  "CHAT_FOTOS_TOPE", "CHAT_FOTO_INVALIDA", "CHAT_CUOTA_DIARIA", "CHAT_PEDIDO_AJENO", "CHAT_NO_DISPONIBLE",
```

- [ ] **Step 3: Correrlas y verlas fallar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project unit tests/unit/errores-codigos.test.ts
# Esperado: FAIL en «traduce cada código del contrato a un mensaje propio» (faltan los 5 de P1·T3).
npx vitest run --project integracion tests/integracion/chat.test.ts tests/integracion/chat-limites.test.ts
# Esperado: las 15 de P1·T1 y T2 PASS; de las 12 de P1·T3, 10 FAIL y las 5 de chat-limites FAIL:
# function public.mensajes_clienta(...) does not exist (o enviar_mensaje_clienta, autorizar_foto_clienta, …).
# Las 2 de las dos conexiones PASAN ya (usan _chat_conversacion_clienta de P1·T2); quedan como guarda del bloqueo.
npx vitest run --project rls tests/rls/chat.test.ts
# Esperado: las 7 de P1·T1 PASS; las 2 de P1·T3 FAIL (firma nula en atributos; «Could not find the function»).
```

- [ ] **Step 4: Escribir §4 en la migración y aplicarla dos veces**

En `saskesita/supabase/migrations/0053_chat.sql`, inmediatamente antes de la línea `-- ── Cierre`, insertar (con una línea en blanco al final, antes de la marca):

```sql
-- ── §4 · Funciones de la clienta
create or replace function public.mensajes_clienta(p_numero text, p_token text, p_auth_uid uuid,
                                                   p_desde_id bigint default null, p_antes_id bigint default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_acc  jsonb;
  v_conv uuid;
  v_c    public.conversaciones%rowtype;
  v_ids  bigint[];
  v_hay  boolean := false;
begin
  perform public._solo_servidor();
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'CHAT_NO_DISPONIBLE');
  end if;
  v_acc := public._chat_conversacion_clienta(p_numero, p_token, p_auth_uid, false);
  if not (v_acc->>'ok')::boolean then
    return v_acc;
  end if;
  v_conv := (v_acc->>'conversacion_id')::uuid;
  if v_conv is null then
    return jsonb_build_object('ok', true, 'conversacion', null, 'mensajes', '[]'::jsonb, 'hay_anteriores', false);
  end if;
  select c.* into v_c from public.conversaciones c where c.id = v_conv;

  -- Páginas de 50 en orden ascendente; si llegan los dos, gana p_desde_id.
  if p_desde_id is not null then
    select coalesce(array_agg(x.id order by x.id), '{}') into v_ids
      from (select m.id from public.mensajes m
             where m.conversacion_id = v_conv and m.id > p_desde_id
             order by m.id limit 50) x;
  else
    select coalesce(array_agg(x.id order by x.id), '{}') into v_ids
      from (select m.id from public.mensajes m
             where m.conversacion_id = v_conv and (p_antes_id is null or m.id < p_antes_id)
             order by m.id desc limit 50) x;
    v_hay := cardinality(v_ids) > 0
             and exists (select 1 from public.mensajes m where m.conversacion_id = v_conv and m.id < v_ids[1]);
  end if;

  return jsonb_build_object(
    'ok', true,
    'conversacion', jsonb_build_object(
      'id', v_c.id,
      'estado', v_c.estado,
      'sin_leer', (select count(*)::int from public.mensajes m
                    where m.conversacion_id = v_conv and m.autor = 'tienda' and m.id > v_c.clienta_leyo_hasta),
      'fotos_usadas', public._chat_fotos_vivas(v_conv),
      'clienta_escribio', exists (select 1 from public.mensajes m
                                   where m.conversacion_id = v_conv and m.autor = 'clienta')),
    'mensajes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id,
               'autor', m.autor,
               'firma', case when m.autor = 'tienda' then 'Saskesita' end,
               'texto', m.texto,
               'creado_en', m.creado_en,
               'pedido_numero', pe.numero,
               'fotos', coalesce((select jsonb_agg(f.id order by f.subida_en, f.id)
                                    from public.mensajes_fotos f where f.mensaje_id = m.id), '[]'::jsonb))
             order by m.id)
        from public.mensajes m
        left join public.pedidos pe on pe.id = m.pedido_id
       where m.conversacion_id = v_conv and m.id = any(v_ids)), '[]'::jsonb),
    'hay_anteriores', v_hay);
end;
$$;
revoke all on function public.mensajes_clienta(text, text, uuid, bigint, bigint)
  from public, anon, authenticated, service_role;
grant execute on function public.mensajes_clienta(text, text, uuid, bigint, bigint) to service_role;
comment on function public.mensajes_clienta(text, text, uuid, bigint, bigint) is
  '0053: la conversación de la clienta y una página de 50 mensajes, con la firma de la tienda y sin el personal.';

create or replace function public.enviar_mensaje_clienta(p_numero text, p_token text, p_auth_uid uuid,
                                                         p_pedido_numero text, p_texto text, p_fotos uuid[],
                                                         p_visto_hasta bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_acc    jsonb;
  v_conv   uuid;
  v_pedido uuid;
begin
  perform public._solo_servidor();
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'CHAT_NO_DISPONIBLE');
  end if;
  -- Sin fotos crea la conversación; con fotos ya debe existir (las autorizó autorizar_foto_clienta).
  v_acc := public._chat_conversacion_clienta(p_numero, p_token, p_auth_uid, coalesce(cardinality(p_fotos), 0) = 0);
  if not (v_acc->>'ok')::boolean then
    return v_acc;
  end if;
  v_conv := (v_acc->>'conversacion_id')::uuid;
  if v_conv is null then
    return jsonb_build_object('ok', false, 'error', 'CHAT_FOTO_VENCIDA');
  end if;

  -- El pedido marcado: de la cuenta y sin borrar, o el de la invitada. Nulo o '' es «ninguno».
  if coalesce(p_pedido_numero, '') <> '' then
    if v_acc->>'cliente_id' is not null then
      select pe.id into v_pedido from public.pedidos pe
       where pe.numero = p_pedido_numero
         and pe.cliente_id = (v_acc->>'cliente_id')::uuid
         and pe.eliminado_en is null;
    else
      select pe.id into v_pedido from public.pedidos pe
       where pe.numero = p_pedido_numero and pe.id = (v_acc->>'pedido_id')::uuid;
    end if;
    if v_pedido is null then
      return jsonb_build_object('ok', false, 'error', 'CHAT_PEDIDO_AJENO');
    end if;
  end if;

  return public._chat_registrar_mensaje(v_conv, 'clienta', null, (v_acc->>'acceso_id')::uuid, v_pedido,
                                        p_texto, p_fotos, p_visto_hasta);
end;
$$;
revoke all on function public.enviar_mensaje_clienta(text, text, uuid, text, text, uuid[], bigint)
  from public, anon, authenticated, service_role;
grant execute on function public.enviar_mensaje_clienta(text, text, uuid, text, text, uuid[], bigint) to service_role;
comment on function public.enviar_mensaje_clienta(text, text, uuid, text, text, uuid[], bigint) is
  '0053: la clienta manda un mensaje: crea su conversación si no la tiene, revisa el pedido marcado y lo registra.';

create or replace function public.autorizar_foto_clienta(p_numero text, p_token text, p_auth_uid uuid,
                                                         p_mime text, p_tamano integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_acc  jsonb;
  v_conv uuid;
  v_ruta text;
begin
  perform public._solo_servidor();
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'CHAT_NO_DISPONIBLE');
  end if;
  -- 1. Tipo y tamaño.
  if p_mime is null or p_mime not in ('image/jpeg', 'image/png', 'image/webp')
     or p_tamano is null or p_tamano not between 1 and 5242880 then
    return jsonb_build_object('ok', false, 'error', 'CHAT_FOTO_INVALIDA');
  end if;
  -- 2. Acceso; crea la conversación si no la tiene.
  v_acc := public._chat_conversacion_clienta(p_numero, p_token, p_auth_uid, true);
  if not (v_acc->>'ok')::boolean then
    return v_acc;
  end if;
  v_conv := (v_acc->>'conversacion_id')::uuid;
  -- 3. Bloquea la conversación, en una sentencia aparte.
  perform 1 from public.conversaciones c where c.id = v_conv for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'CHAT_NO_EXISTE');
  end if;
  -- 4. Tope de 50 fotos vivas, de los dos lados.
  if public._chat_fotos_vivas(v_conv) >= 50 then
    return jsonb_build_object('ok', false, 'error', 'CHAT_FOTOS_TOPE');
  end if;
  -- 5. Cuota en MB de todas las clientas desde las 00:00 del Centro; cada autorizada cuenta 5 MB.
  if (select coalesce(sum(f.tamano_bytes), 0) from public.mensajes_fotos f
       where f.subida_por = 'clienta'
         and f.subida_en >= (date_trunc('day', now() at time zone 'America/Mexico_City')
                             at time zone 'America/Mexico_City')) + 5242880 > 157286400 then
    return jsonb_build_object('ok', false, 'error', 'CHAT_CUOTA_DIARIA');
  end if;
  -- 6. Cuota en fotos de toda la tienda web: 200 al día. Se regresa: el contador queda guardado.
  if not public.consumir_rate_limit('chat_fotos:global', 200, 86400) then
    return jsonb_build_object('ok', false, 'error', 'CHAT_CUOTA_DIARIA');
  end if;
  -- 7. La foto autorizada: la ruta la pone la base.
  v_ruta := v_conv || '/' || gen_random_uuid() || '.'
            || case p_mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' else 'webp' end;
  insert into public.mensajes_fotos (conversacion_id, ruta, mime, tamano_bytes, subida_por)
  values (v_conv, v_ruta, p_mime, 5242880, 'clienta');
  return jsonb_build_object('ok', true, 'ruta', v_ruta);
end;
$$;
revoke all on function public.autorizar_foto_clienta(text, text, uuid, text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.autorizar_foto_clienta(text, text, uuid, text, integer) to service_role;
comment on function public.autorizar_foto_clienta(text, text, uuid, text, integer) is
  '0053: autoriza una foto de la clienta (tipo, tamaño, tope de 50 y cuotas del día) y regresa la ruta donde subirla.';

create or replace function public.registrar_foto_clienta(p_numero text, p_token text, p_auth_uid uuid,
                                                         p_ruta text, p_sha256 text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_acc  jsonb;
  v_conv uuid;
  v_foto public.mensajes_fotos%rowtype;
  v_obj  record;
begin
  perform public._solo_servidor();
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'CHAT_NO_DISPONIBLE');
  end if;
  -- 1. Acceso, sin crear: sin conversación no hay foto autorizada.
  v_acc := public._chat_conversacion_clienta(p_numero, p_token, p_auth_uid, false);
  if not (v_acc->>'ok')::boolean then
    return v_acc;
  end if;
  v_conv := (v_acc->>'conversacion_id')::uuid;
  if v_conv is null then
    return jsonb_build_object('ok', false, 'error', 'CHAT_FOTO_VENCIDA');
  end if;
  -- 2. La huella.
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'error', 'CHAT_FOTO_INVALIDA');
  end if;
  -- 3. La foto autorizada, suya, sin confirmar, sin mandar y de menos de 24 h.
  select f.* into v_foto
    from public.mensajes_fotos f
   where f.ruta = p_ruta
     and f.conversacion_id = v_conv
     and f.subida_por = 'clienta'
     and f.sha256 is null
     and f.mensaje_id is null
     and f.subida_en >= now() - interval '24 hours'
     for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'CHAT_FOTO_VENCIDA');
  end if;
  -- 4. El archivo en el depósito, como registrar_comprobante (0036).
  select o.metadata->>'mimetype' as mime, (o.metadata->>'size')::bigint as tamano
    into v_obj
    from storage.objects o
   where o.bucket_id = 'mensajes' and o.name = p_ruta;
  if not found or v_obj.mime is distinct from v_foto.mime
     or v_obj.tamano is null or v_obj.tamano not between 1 and 5242880 then
    return jsonb_build_object('ok', false, 'error', 'CHAT_FOTO_INVALIDA');
  end if;
  -- 5. Confirmada, con su tamaño real.
  update public.mensajes_fotos f set sha256 = p_sha256, tamano_bytes = v_obj.tamano where f.id = v_foto.id;
  return jsonb_build_object('ok', true, 'foto_id', v_foto.id);
end;
$$;
revoke all on function public.registrar_foto_clienta(text, text, uuid, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_foto_clienta(text, text, uuid, text, text) to service_role;
comment on function public.registrar_foto_clienta(text, text, uuid, text, text) is
  '0053: confirma una foto autorizada de la clienta con su huella, si el archivo del depósito es del tipo y tamaño correctos.';

create or replace function public.marcar_leida_clienta(p_numero text, p_token text, p_auth_uid uuid,
                                                       p_hasta_id bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_acc  jsonb;
  v_conv uuid;
  v_leyo bigint;
begin
  perform public._solo_servidor();
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'CHAT_NO_DISPONIBLE');
  end if;
  v_acc := public._chat_conversacion_clienta(p_numero, p_token, p_auth_uid, false);
  if not (v_acc->>'ok')::boolean then
    return v_acc;
  end if;
  v_conv := (v_acc->>'conversacion_id')::uuid;
  if v_conv is null then
    return jsonb_build_object('ok', true);
  end if;
  select c.clienta_leyo_hasta into v_leyo from public.conversaciones c where c.id = v_conv for update;
  if not found then
    return jsonb_build_object('ok', true);
  end if;
  v_leyo := greatest(v_leyo, least(coalesce(p_hasta_id, 0),
                                   coalesce((select max(m.id) from public.mensajes m
                                              where m.conversacion_id = v_conv), 0)));
  update public.conversaciones c
     set clienta_leyo_hasta = v_leyo,
         clienta_sin_leer_desde = public._chat_sin_leer_desde(c.id, 'tienda', v_leyo)
   where c.id = v_conv;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.marcar_leida_clienta(text, text, uuid, bigint)
  from public, anon, authenticated, service_role;
grant execute on function public.marcar_leida_clienta(text, text, uuid, bigint) to service_role;
comment on function public.marcar_leida_clienta(text, text, uuid, bigint) is
  '0053: mueve el lado de la clienta de lo leído (6.2), sin retroceder ni pasar del último mensaje.';

create or replace function public.foto_clienta(p_numero text, p_token text, p_auth_uid uuid, p_foto_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_acc  jsonb;
  v_ruta text;
begin
  perform public._solo_servidor();
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'CHAT_NO_DISPONIBLE');
  end if;
  v_acc := public._chat_conversacion_clienta(p_numero, p_token, p_auth_uid, false);
  if not (v_acc->>'ok')::boolean then
    return v_acc;
  end if;
  -- De su conversación: mandada por cualquiera de los dos, o suya, pendiente y confirmada.
  select f.ruta into v_ruta
    from public.mensajes_fotos f
   where f.id = p_foto_id
     and f.conversacion_id = (v_acc->>'conversacion_id')::uuid
     and (f.mensaje_id is not null or (f.subida_por = 'clienta' and f.sha256 is not null));
  if v_ruta is null then
    return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
  end if;
  return jsonb_build_object('ok', true, 'ruta', v_ruta);
end;
$$;
revoke all on function public.foto_clienta(text, text, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.foto_clienta(text, text, uuid, uuid) to service_role;
comment on function public.foto_clienta(text, text, uuid, uuid) is
  '0053: la ruta de una foto que la clienta puede ver; la tienda web la firma con el service role.';

```

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql
# Esperado, las dos veces: sin ERROR, termina en NOTIFY y COMMIT.
```

- [ ] **Step 5: Los tipos de las seis y los cinco códigos**

En `saskesita/src/types/supabase.ts`, cada bloque inmediatamente antes de la línea que empieza con su ancla:

Antes de `      autorizar_subida_comprobante:`:

```ts
      autorizar_foto_clienta: {
        Args: {
          p_auth_uid: string
          p_mime: string
          p_numero: string
          p_tamano: number
          p_token: string
        }
        Returns: Json
      }
```

Antes de `      es_admin:`:

```ts
      enviar_mensaje_clienta: {
        Args: {
          p_auth_uid: string
          p_fotos: string[]
          p_numero: string
          p_pedido_numero: string
          p_texto: string
          p_token: string
          p_visto_hasta: number
        }
        Returns: Json
      }
```

Antes de `      iniciar_plazo_liquidacion:`:

```ts
      foto_clienta: {
        Args: {
          p_auth_uid: string
          p_foto_id: string
          p_numero: string
          p_token: string
        }
        Returns: Json
      }
```

Antes de `      marcar_preventa_lista:`:

```ts
      marcar_leida_clienta: {
        Args: {
          p_auth_uid: string
          p_hasta_id: number
          p_numero: string
          p_token: string
        }
        Returns: Json
      }
```

Antes de `      mi_pedido:`:

```ts
      mensajes_clienta: {
        Args: {
          p_antes_id?: number
          p_auth_uid: string
          p_desde_id?: number
          p_numero: string
          p_token: string
        }
        Returns: Json
      }
```

Antes de `      registrar_llegada: {`:

```ts
      registrar_foto_clienta: {
        Args: {
          p_auth_uid: string
          p_numero: string
          p_ruta: string
          p_sha256: string
          p_token: string
        }
        Returns: Json
      }
```

Comparar con `gen types` (G7), sin tocar el repo:

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
npx supabase gen types typescript --local > /private/tmp/claude-503/s/627131783102/scratchpad/tipos-p1t3.ts
for f in autorizar_foto_clienta enviar_mensaje_clienta foto_clienta marcar_leida_clienta mensajes_clienta registrar_foto_clienta; do
  diff <(awk -v f="      $f: {" '$0==f{p=1} p{print} p&&/^      }$/{exit}' /private/tmp/claude-503/s/627131783102/scratchpad/tipos-p1t3.ts) \
       <(awk -v f="      $f: {" '$0==f{p=1} p{print} p&&/^      }$/{exit}' src/types/supabase.ts) && echo "$f igual"
done
# Esperado: las seis «igual». Si una no, se copia la forma de gen types.
```

En `saskesita/src/lib/errores/codigos.ts`, debajo de `  CHAT_EN_TU_CUENTA: "Este pedido es de una cuenta: escríbenos desde Mi cuenta → Mensajes.",` y antes de `} as const satisfies Record<string, string>;`, agregar:

```ts
  CHAT_FOTOS_TOPE: "Esta conversación ya tiene 50 fotos, el máximo. Puedes seguir escribiendo.",
  CHAT_FOTO_INVALIDA: "Esa foto no se pudo leer. Prueba con otra o con una captura de pantalla.",
  CHAT_CUOTA_DIARIA:
    "Por ahora no podemos recibir más fotos. Manda tu mensaje sin foto o inténtalo más tarde.",
  CHAT_PEDIDO_AJENO: "Ese pedido no es de esta cuenta.",
  CHAT_NO_DISPONIBLE: "Los mensajes todavía no están disponibles. Escríbenos por WhatsApp.",
```

(`CHAT_CUOTA_DIARIA` pasa de 110 columnas en una línea: va partida, como manda 5.7.)

- [ ] **Step 6: Correr todo y verlo pasar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project unit tests/unit/errores-codigos.test.ts tests/unit/errores-codigos-sql.test.ts
# Esperado: PASS.
npx vitest run --project integracion tests/integracion/chat.test.ts tests/integracion/chat-limites.test.ts
# Esperado: PASS (27 en chat.test.ts y 5 en chat-limites.test.ts).
npx vitest run --project rls tests/rls/chat.test.ts tests/rls/funciones-servidor.test.ts
# Esperado: PASS (las seis tienen p_token y p_auth_uid: funciones-servidor las revisa sin anon ni authenticated).
npx tsc --noEmit
# Esperado: sin errores.
npx eslint tests/helpers/chat.ts tests/integracion/chat.test.ts tests/integracion/chat-limites.test.ts tests/rls/chat.test.ts src/lib/errores/codigos.ts tests/unit/errores-codigos.test.ts
# Esperado: sin errores.
```

- [ ] **Step 7: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/supabase/migrations/0053_chat.sql saskesita/src/types/supabase.ts \
  saskesita/src/lib/errores/codigos.ts saskesita/tests/unit/errores-codigos.test.ts \
  saskesita/tests/integracion/chat.test.ts saskesita/tests/integracion/chat-limites.test.ts \
  saskesita/tests/rls/chat.test.ts saskesita/tests/helpers/chat.ts
git commit -m "$(cat <<'EOF'
feat(0053): las seis funciones de la clienta

§4 de la 0053: mensajes_clienta, enviar_mensaje_clienta,
autorizar_foto_clienta, registrar_foto_clienta, marcar_leida_clienta y
foto_clienta, solo del service role, con la tienda apagada en
CHAT_NO_DISPONIBLE. Límite de 20 mensajes, tope de 50 fotos vivas y
cuota diaria en MB y en fotos. Suma cinco códigos, sus tipos, accesoChat,
subirFotoClienta y las pruebas de límites y de dos conexiones a la vez.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

### Task 4: Las nueve del personal (§5)

**Files:**
- Modify: `saskesita/supabase/migrations/0053_chat.sql` (§5, inmediatamente antes de la línea `-- ── Cierre`)
- Modify: `saskesita/src/types/supabase.ts` (antes de `      adjuntar_comprobante_panel:`, `      autorizar_subida_comprobante:`, `      buscar_catalogo:`, `      corregir_correo_pedido:`, `      es_admin:`, `      marcar_preventa_lista:`, `      mi_pedido:`, `      registrar_llegada: {` y `      resumen_diario_tienda:`)
- Modify: `saskesita/tests/integracion/chat.test.ts` (import y un `describe` al final)
- Modify: `saskesita/tests/rls/chat.test.ts` (dos constantes y un `describe` al final)
- Modify: `saskesita/tests/helpers/chat.ts` (`subirFotoPanel` al final y el import de `./clientes`)

**Interfaces:**
- Consumes: `es_personal`, `auth.uid()`, `_config` (0036); `_chat_crear_conversacion`, `_chat_registrar_mensaje`, `_chat_fotos_vivas`, `_chat_sin_leer_desde` (P1·T2); `llamarChat`, `accesoChat`, `rpcEn`, `encenderEn` (P1·T2 y T3).
- Produces: las funciones 14 a 22 de 5.2 con lo que regresa 5.3; sus tipos (5.8); `subirFotoPanel` (5.12). Las usan P4 (panel) y P2 (`tareas_hoy` no las llama; solo comparte las tablas).

- [ ] **Step 1: El ayudante del personal**

En `saskesita/tests/helpers/chat.ts`, la línea:

```ts
import { admin } from "./clientes";
```

pasa a:

```ts
import { admin, type UsuarioPrueba } from "./clientes";
```

y al final del archivo se agrega:

```ts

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
): Promise<{ fotoId: string; ruta: string; sha256: string }> {
  const mime = o.mime ?? "image/jpeg";
  const bytes = o.bytes ?? bytesFoto(mime);
  const quien: QuienLlama = { userId: o.personal.userId };
  const ruta = await llamarChat<string>(c, quien, o.personal.sb, "autorizar_foto_panel", {
    p_conversacion_id: o.conversacionId,
    p_mime: mime,
    p_tamano: bytes.length,
  });
  await subirAlDeposito(ruta, bytes, mime);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const fotoId = await llamarChat<string>(c, quien, o.personal.sb, "registrar_foto_panel", {
    p_conversacion_id: o.conversacionId,
    p_ruta: ruta,
    p_sha256: sha256,
  });
  return { fotoId, ruta, sha256 };
}
```

- [ ] **Step 2: Las pruebas de las nueve que fallan**

En `saskesita/tests/integracion/chat.test.ts`, dentro del import de `"../helpers/chat"`, debajo de la línea `  subirFotoClienta,` se agrega la línea:

```ts
  subirFotoPanel,
```

y al final del archivo se agrega:

```ts

describe.skipIf(!HAY_DB)("0053 · las nueve del personal (P1·T4)", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;
  let ana: UsuarioPrueba;
  let bea: UsuarioPrueba;
  let jefaId = "";
  let jefaNombre = "";
  const AHORA = Date.now();
  const hace = (horas: number) => new Date(AHORA - horas * 3_600_000);
  const ms = (t: string | null | undefined) => (t == null ? null : new Date(t).getTime());

  beforeAll(async () => {
    [jefa, aux, almacen, ana, bea] = await Promise.all([
      crearAdmin(),
      crearAdmin("auxiliar"),
      crearAdmin("almacen"),
      crearUsuario(),
      crearUsuario(),
    ]);
    const [j] = await consultaPg<{ id: string; nombre: string }>(
      "select id, nombre from public.usuarios_admin where auth_user_id = $1",
      [jefa.userId],
    );
    jefaId = j.id;
    jefaNombre = j.nombre;
  }, 90_000);

  afterAll(async () => {
    await borrarFotosChatDePrueba();
    await limpiarTodo();
  }, 120_000);

  /** Una de las nueve como `quien` (la administradora si no se dice), dentro de `c`. */
  const panel = <T = unknown>(c: Client, fn: string, args: Record<string, unknown>, quien: UsuarioPrueba = jefa) =>
    rpcEn<T>(c, { userId: quien.userId }, fn, args);

  it("con la tienda apagada, las cuatro que escriben dan CHAT_NO_DISPONIBLE y las demás funcionan", async () => {
    const propia = await crearUsuario();
    const conv = await sembrarConversacion({ clienteId: propia.clienteId! });
    const m = await sembrarMensaje({ conversacionId: conv, autor: "clienta" });
    const ahora = new Date();
    await fijarMarcas(conv, {
      ultimo_mensaje_en: ahora,
      ultimo_autor: "clienta",
      esperando_desde: ahora,
      tienda_sin_leer_desde: ahora,
    });
    const escriben = await Promise.all([
      jefa.sb.rpc("enviar_mensaje_panel", {
        p_conversacion_id: conv,
        p_pedido_id: null,
        p_texto: "Hola",
        p_fotos: [],
        p_visto_hasta: m,
      }),
      jefa.sb.rpc("abrir_conversacion_panel", { p_cliente_id: propia.clienteId, p_pedido_id: null }),
      jefa.sb.rpc("autorizar_foto_panel", { p_conversacion_id: conv, p_mime: "image/jpeg", p_tamano: 100 }),
      jefa.sb.rpc("registrar_foto_panel", { p_conversacion_id: conv, p_ruta: "x", p_sha256: "0".repeat(64) }),
    ]);
    for (const r of escriben) expect(r.error?.message ?? "").toMatch(/CHAT_NO_DISPONIBLE/);
    const leen = await Promise.all([
      jefa.sb.rpc("bandeja_mensajes_panel", { p_filtro: "todas", p_q: null, p_pagina: 1 }),
      jefa.sb.rpc("conversacion_panel", { p_id: conv }),
      jefa.sb.rpc("mensajes_de_pedido_panel", { p_pedido_id: randomUUID() }),
    ]);
    for (const r of leen) expect(r.error, r.error?.message).toBeNull();
    const marca = await jefa.sb.rpc("marcar_leida_panel", { p_conversacion_id: conv, p_hasta_id: m });
    expect(marca.error, marca.error?.message).toBeNull();
    const resuelve = await jefa.sb.rpc("resolver_conversacion_panel", { p_conversacion_id: conv });
    expect(resuelve.error, resuelve.error?.message).toBeNull();
    expect(await conversacion(conv)).toMatchObject({
      estado: "resuelta",
      resuelta_por: jefaId,
      tienda_leyo_hasta: m,
      tienda_sin_leer_desde: null,
      esperando_desde: null,
    });
    expect(await mensajesDe(conv)).toHaveLength(1);
  }, 60_000);

  it("enviar_mensaje_panel: firma con la persona, revisa el pedido marcado y lanza los errores de la base", async () => {
    const suyo = await pedidoConToken({ sb: ana.sb });
    const ajeno = await pedidoConToken({ sb: bea.sb });
    const invitada = await pedidoConToken();
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const m1 = await sembrarMensaje({ conversacionId: conv, autor: "clienta" }, c);
      const enviar = (args: Record<string, unknown>, quien: UsuarioPrueba = jefa) =>
        panel<string>(
          c,
          "enviar_mensaje_panel",
          { p_conversacion_id: conv, p_pedido_id: null, p_texto: "Hola", p_fotos: [], p_visto_hasta: 0, ...args },
          quien,
        );
      expect((await enviar({ p_pedido_id: ajeno.id })).error).toMatch(/CHAT_PEDIDO_AJENO/);
      expect((await enviar({ p_pedido_id: invitada.id })).error).toMatch(/CHAT_PEDIDO_AJENO/);
      expect((await enviar({ p_pedido_id: randomUUID() })).error).toMatch(/CHAT_PEDIDO_AJENO/);
      expect((await enviar({ p_conversacion_id: randomUUID() })).error).toMatch(/CHAT_NO_EXISTE/);
      expect((await enviar({ p_texto: " \n " })).error).toMatch(/CHAT_MENSAJE_VACIO/);
      expect((await enviar({ p_texto: "x".repeat(2001) })).error).toMatch(/CHAT_TEXTO_LARGO/);
      expect((await enviar({ p_fotos: [randomUUID(), randomUUID(), randomUUID(), randomUUID()] })).error).toMatch(
        /CHAT_FOTOS_MAXIMO/,
      );
      expect((await enviar({ p_fotos: [randomUUID()] })).error).toMatch(/CHAT_FOTO_VENCIDA/);
      for (const quien of [almacen, ana]) expect((await enviar({}, quien)).error).toMatch(/ROL_INSUFICIENTE/);
      const r = await enviar({ p_pedido_id: suyo.id, p_visto_hasta: m1 });
      expect(r.error).toBeNull();
      const id = Number(r.data);
      expect((await mensajesDe(conv, c)).find((m) => m.id === id)).toMatchObject({
        autor: "tienda",
        personal_id: jefaId,
        pedido_id: suyo.id,
        acceso_id: null,
        texto: "Hola",
      });
      expect(await conversacion(conv, c)).toMatchObject({
        tienda_leyo_hasta: m1,
        ultimo_autor: "tienda",
        esperando_desde: null,
      });
      expect((await enviar({ p_texto: "Yo también" }, aux)).error).toBeNull();
      const convInvitada = await sembrarConversacion({ pedidoId: invitada.id }, c);
      expect((await enviar({ p_conversacion_id: convInvitada, p_pedido_id: invitada.id })).error).toBeNull();
      expect((await enviar({ p_conversacion_id: convInvitada, p_pedido_id: suyo.id })).error).toMatch(
        /CHAT_PEDIDO_AJENO/,
      );
    });
  }, 120_000);

  it("abrir_conversacion_panel: la de la cuenta (por pedido o por clienta), la de la invitada, la misma si ya existe y sus errores", async () => {
    const suyo = await pedidoConToken({ sb: ana.sb });
    const invitada = await pedidoConToken();
    await enTransaccion(async (c) => {
      await encenderEn(c);
      const abrir = (cliente: string | null, pedido: string | null, quien: UsuarioPrueba = jefa) =>
        panel<string>(c, "abrir_conversacion_panel", { p_cliente_id: cliente, p_pedido_id: pedido }, quien);
      const deCuenta = (await abrir(null, suyo.id)).data!;
      expect(deCuenta).toEqual(expect.any(String));
      expect((await abrir(ana.clienteId!, null)).data).toBe(deCuenta);
      expect((await abrir(ana.clienteId!, suyo.id, aux)).data).toBe(deCuenta);
      expect(await conversacion(deCuenta, c)).toMatchObject({
        cliente_id: ana.clienteId,
        pedido_id: null,
        ultimo_mensaje_en: null,
      });
      const deInvitada = (await abrir(null, invitada.id)).data!;
      expect(await conversacion(deInvitada, c)).toMatchObject({ cliente_id: null, pedido_id: invitada.id });
      expect((await abrir(null, invitada.id)).data).toBe(deInvitada);
      expect((await abrir(bea.clienteId!, suyo.id)).error).toMatch(/CHAT_PEDIDO_AJENO/);
      expect((await abrir(ana.clienteId!, invitada.id)).error).toMatch(/CHAT_PEDIDO_AJENO/);
      expect((await abrir(null, randomUUID())).error).toMatch(/PEDIDO_INEXISTENTE/);
      expect((await abrir(randomUUID(), null)).error).toMatch(/CHAT_NO_EXISTE/);
      expect((await abrir(null, null)).error).toMatch(/CHAT_NO_EXISTE/);
      expect((await abrir(ana.clienteId!, null, almacen)).error).toMatch(/ROL_INSUFICIENTE/);
      await c.query("update public.pedidos set eliminado_en = now() where id = $1", [invitada.id]);
      expect((await abrir(null, invitada.id)).error).toMatch(/PEDIDO_INEXISTENTE/);
      // Abrir no manda nada ni encola avisos.
      expect(await mensajesDe(deCuenta, c)).toEqual([]);
      expect(await avisosChat(deCuenta, c)).toEqual([]);
    });
  }, 90_000);

  it("marcar_leida_panel y resolver_conversacion_panel funcionan con la tienda apagada; un mensaje de la clienta reabre", async () => {
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const m1 = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: hace(2) }, c);
      const m2 = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: hace(1) }, c);
      await fijarMarcas(
        conv,
        { esperando_desde: hace(2), tienda_sin_leer_desde: hace(2), ultimo_mensaje_en: hace(1), ultimo_autor: "clienta" },
        c,
      );
      const marcar = (id: string, hasta: number | null) =>
        panel(c, "marcar_leida_panel", { p_conversacion_id: id, p_hasta_id: hasta });
      expect((await marcar(randomUUID(), 1)).error).toBeNull();
      expect((await marcar(conv, m1)).error).toBeNull();
      let cv = (await conversacion(conv, c))!;
      expect(cv.tienda_leyo_hasta).toBe(m1);
      expect(ms(cv.tienda_sin_leer_desde)).toBe(hace(1).getTime());
      await marcar(conv, null);
      expect((await conversacion(conv, c))!.tienda_leyo_hasta).toBe(m1);
      await marcar(conv, 999_999_999_999);
      cv = (await conversacion(conv, c))!;
      expect(cv).toMatchObject({ tienda_leyo_hasta: m2, tienda_sin_leer_desde: null, clienta_leyo_hasta: 0 });
      // Leer no es contestar.
      expect(ms(cv.esperando_desde)).toBe(hace(2).getTime());

      const resolver = (id: string, quien: UsuarioPrueba = jefa) =>
        panel(c, "resolver_conversacion_panel", { p_conversacion_id: id }, quien);
      expect((await resolver(randomUUID())).error).toMatch(/CHAT_NO_EXISTE/);
      expect((await resolver(conv, almacen)).error).toMatch(/ROL_INSUFICIENTE/);
      expect((await resolver(conv)).error).toBeNull();
      cv = (await conversacion(conv, c))!;
      expect(cv).toMatchObject({ estado: "resuelta", resuelta_por: jefaId, esperando_desde: null });
      expect(cv.resuelta_en).not.toBeNull();
      // Ya resuelta, no cambia: sigue con la primera que la resolvió.
      expect((await resolver(conv, aux)).error).toBeNull();
      expect((await conversacion(conv, c))!.resuelta_por).toBe(jefaId);

      const r = await rpcEn<{ ok: boolean }>(c, "postgres", "_chat_registrar_mensaje", {
        p_conversacion_id: conv,
        p_autor: "clienta",
        p_personal_id: null,
        p_acceso_id: null,
        p_pedido_id: null,
        p_texto: "Otra pregunta",
        p_fotos: [],
        p_visto_hasta: 0,
      });
      expect(r.data?.ok).toBe(true);
      expect(await conversacion(conv, c)).toMatchObject({ estado: "abierta", resuelta_en: null, resuelta_por: null });
    });
  }, 60_000);

  it("autorizar_foto_panel y registrar_foto_panel: tipo, tamaño, sin cuota diaria, archivo del depósito y tope de 50", async () => {
    await enTransaccion(async (c) => {
      await encenderEn(c);
      // La cuota de las clientas, llena: a la tienda no le aplica.
      await c.query(
        `insert into public.rate_limits (clave, ventana_inicio, conteo)
         values ('chat_fotos:global', to_timestamp(floor(extract(epoch from now()) / 86400) * 86400), 200)
         on conflict (clave, ventana_inicio) do update set conteo = 200`,
      );
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const autorizar = (args: Record<string, unknown>, quien: UsuarioPrueba = jefa) =>
        panel<string>(
          c,
          "autorizar_foto_panel",
          { p_conversacion_id: conv, p_mime: "image/jpeg", p_tamano: 1000, ...args },
          quien,
        );
      for (const malo of [{ p_mime: "image/gif" }, { p_mime: null }, { p_tamano: 0 }, { p_tamano: 5_242_881 }]) {
        expect((await autorizar(malo)).error).toMatch(/CHAT_FOTO_INVALIDA/);
      }
      expect((await autorizar({ p_conversacion_id: randomUUID() })).error).toMatch(/CHAT_NO_EXISTE/);
      expect((await autorizar({}, almacen)).error).toMatch(/ROL_INSUFICIENTE/);

      const foto = await subirFotoPanel({ personal: jefa, conversacionId: conv, mime: "image/webp" }, c);
      expect(foto.ruta).toMatch(RUTA_FOTO);
      const {
        rows: [f],
      } = await c.query(
        "select sha256, tamano_bytes, mime, subida_por, personal_id, mensaje_id from public.mensajes_fotos where id = $1",
        [foto.fotoId],
      );
      expect(f).toEqual({
        sha256: foto.sha256,
        tamano_bytes: 28,
        mime: "image/webp",
        subida_por: "tienda",
        personal_id: jefaId,
        mensaje_id: null,
      });

      const ruta2 = (await autorizar({})).data!;
      const sha = "b".repeat(64);
      const registrar = (ruta: string, s: string | null) =>
        panel<string>(c, "registrar_foto_panel", { p_conversacion_id: conv, p_ruta: ruta, p_sha256: s });
      expect((await registrar(ruta2, "x")).error).toMatch(/CHAT_FOTO_INVALIDA/);
      expect((await registrar(`${conv}/${randomUUID()}.jpg`, sha)).error).toMatch(/CHAT_FOTO_VENCIDA/);
      // Sin el archivo en el depósito.
      expect((await registrar(ruta2, sha)).error).toMatch(/CHAT_FOTO_INVALIDA/);
      // La clienta no confirma una foto de la tienda.
      const deLaClienta = await rpcEn(c, "servidor", "registrar_foto_clienta", {
        ...accesoChat({ numero: null, authUid: ana.userId }),
        p_ruta: ruta2,
        p_sha256: sha,
      });
      expect(deLaClienta.data).toEqual({ ok: false, error: "CHAT_FOTO_VENCIDA" });

      const enviado = await panel(c, "enviar_mensaje_panel", {
        p_conversacion_id: conv,
        p_pedido_id: null,
        p_texto: "",
        p_fotos: [foto.fotoId],
        p_visto_hasta: 0,
      });
      expect(enviado.error).toBeNull();
      // Tope: la mandada, la de ruta2 y 48 más son 50 vivas.
      await c.query(
        `insert into public.mensajes_fotos (conversacion_id, ruta, mime, tamano_bytes, subida_por)
         select cv.id, cv.id::text || '/' || gen_random_uuid() || '.jpg', 'image/jpeg', 5242880, 'tienda'
           from public.conversaciones cv, generate_series(1, 48)
          where cv.id = $1::uuid`,
        [conv],
      );
      expect((await autorizar({})).error).toMatch(/CHAT_FOTOS_TOPE/);
    });
  }, 90_000);

  it("bandeja_mensajes_panel: filtros, orden, páginas y búsqueda por nombre, correo y número; nombre, pedido, extracto y fotos", async () => {
    const suyo = await pedidoConToken({ sb: ana.sb });
    const invitada = await pedidoConToken();
    const sinNombre = await pedidoConToken();
    const sinMensajes = await pedidoConToken();
    await enTransaccion(async (c) => {
      const marca = `zq${randomUUID().replace(/-/g, "").slice(0, 10)}`;
      await c.query("update public.clientes set nombre = $2 where id = $1", [ana.clienteId, `Ana ${marca} Pérez`]);
      await c.query("update public.clientes set nombre = $2 where id = $1", [bea.clienteId, `Bea ${marca}`]);
      const destinatario = (id: string, nombre: string) =>
        c.query(
          `update public.pedidos
              set direccion_envio = coalesce(direccion_envio, '{}'::jsonb) || jsonb_build_object('nombre_destinatario', $2::text)
            where id = $1`,
          [id, nombre],
        );
      await destinatario(invitada.id, `Bety ${marca}`);
      await destinatario(sinNombre.id, "  ");
      await destinatario(sinMensajes.id, `Vacía ${marca}`);
      await c.query("update public.pedidos set email = $2 where id = $1", [sinNombre.id, `${marca}.sin@saskesita.test`]);

      // A: cuenta de Ana, sin contestar desde hace 3 h; su último mensaje es solo de 2 fotos.
      const a = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      await sembrarMensaje({ conversacionId: a, autor: "clienta", texto: "Hola", creadoEn: hace(5) }, c);
      await sembrarMensaje(
        { conversacionId: a, autor: "tienda", texto: "Dime", pedidoId: suyo.id, personalId: jefaId, creadoEn: hace(4) },
        c,
      );
      const a3 = await sembrarMensaje({ conversacionId: a, autor: "clienta", texto: "", creadoEn: hace(3) }, c);
      await sembrarFoto({ conversacionId: a, mensajeId: a3 }, c);
      await sembrarFoto({ conversacionId: a, mensajeId: a3 }, c);
      await fijarMarcas(
        a,
        { esperando_desde: hace(3), ultimo_mensaje_en: hace(3), ultimo_autor: "clienta", tienda_sin_leer_desde: hace(3) },
        c,
      );
      // B: invitada «Bety», sin contestar desde hace 6 h, con un texto de 90 caracteres.
      const b = await sembrarConversacion({ pedidoId: invitada.id }, c);
      await sembrarMensaje({ conversacionId: b, autor: "clienta", texto: "Á".repeat(90), creadoEn: hace(6) }, c);
      await fijarMarcas(b, { esperando_desde: hace(6), ultimo_mensaje_en: hace(6), ultimo_autor: "clienta" }, c);
      // C: invitada sin nombre, contestada hace 1 h.
      const cc = await sembrarConversacion({ pedidoId: sinNombre.id }, c);
      await sembrarMensaje(
        { conversacionId: cc, autor: "tienda", texto: "Listo", personalId: jefaId, creadoEn: hace(1) },
        c,
      );
      await fijarMarcas(cc, { ultimo_mensaje_en: hace(1), ultimo_autor: "tienda" }, c);
      // D: cuenta de Bea, resuelta, último mensaje hace 2 h.
      const d = await sembrarConversacion({ clienteId: bea.clienteId! }, c);
      await sembrarMensaje({ conversacionId: d, autor: "clienta", texto: "Gracias", creadoEn: hace(2) }, c);
      await fijarMarcas(d, { estado: "resuelta", ultimo_mensaje_en: hace(2), ultimo_autor: "clienta" }, c);
      // E: sin mensajes; no sale.
      await sembrarConversacion({ pedidoId: sinMensajes.id }, c);

      const bandeja = async (
        filtro: string | null,
        q: string | null,
        pagina: number | null = 1,
        quien: UsuarioPrueba = jefa,
      ) => {
        const r = await panel<{ total: number; filas: Record<string, unknown>[] }>(
          c,
          "bandeja_mensajes_panel",
          { p_filtro: filtro, p_q: q, p_pagina: pagina },
          quien,
        );
        if (r.error) throw new Error(r.error);
        return r.data!;
      };
      const ids = (x: { filas: Record<string, unknown>[] }) => x.filas.map((f) => f.id);

      const todas = await bandeja("todas", marca);
      expect(todas.total).toBe(4);
      expect(ids(todas)).toEqual([b, a, cc, d]);
      expect(ids(await bandeja(null, marca))).toEqual([b, a, cc, d]);
      expect(ids(await bandeja("otra_cosa", marca))).toEqual([b, a, cc, d]);
      expect(ids(await bandeja("sin_contestar", marca))).toEqual([b, a]);
      expect(ids(await bandeja("resueltas", marca))).toEqual([d]);
      expect(await bandeja("todas", marca, 2)).toEqual({ total: 4, filas: [] });
      expect(ids(await bandeja("todas", marca, 0))).toEqual([b, a, cc, d]);
      expect(ids(await bandeja("todas", marca, null))).toEqual([b, a, cc, d]);
      expect((await bandeja("todas", marca, 1, aux)).total).toBe(4);

      const fila = (id: string) => todas.filas.find((f) => f.id === id)!;
      expect(fila(a)).toEqual({
        id: a,
        nombre: `Ana ${marca} Pérez`,
        invitada: false,
        pedido_numero: suyo.numero,
        extracto: "",
        fotos: 2,
        ultimo_autor: "clienta",
        ultimo_mensaje_en: expect.any(String),
        esperando_desde: expect.any(String),
        sin_leer: true,
        estado: "abierta",
      });
      expect(ms(fila(a).esperando_desde as string)).toBe(hace(3).getTime());
      expect(fila(b)).toMatchObject({
        nombre: `Bety ${marca}`,
        invitada: true,
        pedido_numero: invitada.numero,
        extracto: "Á".repeat(80),
        fotos: 0,
        sin_leer: false,
      });
      expect(fila(cc)).toMatchObject({
        nombre: null,
        invitada: true,
        pedido_numero: sinNombre.numero,
        extracto: "Listo",
        ultimo_autor: "tienda",
        esperando_desde: null,
      });
      expect(fila(d)).toMatchObject({ nombre: `Bea ${marca}`, estado: "resuelta", pedido_numero: null });

      // Búsqueda: sin acentos ni mayúsculas y por el principio de cada palabra; correo; número.
      expect(ids(await bandeja("todas", `PÉREZ ${marca}`))).toEqual([a]);
      expect(ids(await bandeja("todas", `${marca}.sin`))).toEqual([cc]);
      expect(ids(await bandeja("todas", `bet ${marca.slice(0, 7)}`))).toEqual([b]);
      expect(ids(await bandeja("todas", suyo.numero))).toEqual([a]);
      expect(ids(await bandeja("todas", invitada.numero.toLowerCase().replace("-", "")))).toEqual([b]);
      expect(ids(await bandeja("todas", ` ${invitada.numero} `))).toEqual([b]);

      for (const quien of [almacen, ana]) {
        const r = await panel(c, "bandeja_mensajes_panel", { p_filtro: "todas", p_q: null, p_pagina: 1 }, quien);
        expect(r.error).toMatch(/ROL_INSUFICIENTE/);
      }
    });
  }, 120_000);

  it("conversacion_panel: la clienta, sus pedidos, los mensajes con el nombre del personal y las páginas; CHAT_NO_EXISTE", async () => {
    const p1 = await pedidoConToken({ sb: ana.sb });
    const invitada = await pedidoConToken();
    await enTransaccion(async (c) => {
      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const m1 = await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Hola", pedidoId: p1.id }, c);
      const m2 = await sembrarMensaje(
        { conversacionId: conv, autor: "tienda", texto: "Hola, Ana", personalId: jefaId },
        c,
      );
      const f = await sembrarFoto({ conversacionId: conv, mensajeId: m2, subidaPor: "tienda" }, c);
      await fijarMarcas(
        conv,
        { estado: "resuelta", ultimo_mensaje_en: new Date(AHORA), ultimo_autor: "tienda", tienda_leyo_hasta: m1 },
        c,
      );
      await c.query("update public.conversaciones set resuelta_en = now(), resuelta_por = $2 where id = $1", [
        conv,
        jefaId,
      ]);
      const {
        rows: [cl],
      } = await c.query(
        "select nullif(btrim(nombre), '') as nombre, email, telefono from public.clientes where id = $1",
        [ana.clienteId],
      );
      const r = await panel<Record<string, unknown>>(
        c,
        "conversacion_panel",
        { p_id: conv, p_desde_id: null, p_antes_id: null },
        aux,
      );
      expect(r.error).toBeNull();
      expect(r.data).toEqual({
        conversacion: {
          id: conv,
          estado: "resuelta",
          resuelta_en: expect.any(String),
          resuelta_por_nombre: jefaNombre,
          creada_en: expect.any(String),
          ultimo_mensaje_en: expect.any(String),
          ultimo_autor: "tienda",
          esperando_desde: null,
          sin_leer: false,
          tienda_leyo_hasta: m1,
          fotos_usadas: 1,
        },
        clienta: { ...cl, cliente_id: ana.clienteId, invitada: false },
        pedidos: expect.arrayContaining([
          { id: p1.id, numero: p1.numero, estado: expect.any(String), creado_en: expect.any(String) },
        ]),
        mensajes: [
          {
            id: m1,
            autor: "clienta",
            personal_nombre: null,
            texto: "Hola",
            creado_en: expect.any(String),
            pedido_id: p1.id,
            pedido_numero: p1.numero,
            fotos: [],
          },
          {
            id: m2,
            autor: "tienda",
            personal_nombre: jefaNombre,
            texto: "Hola, Ana",
            creado_en: expect.any(String),
            pedido_id: null,
            pedido_numero: null,
            fotos: [f.id],
          },
        ],
        hay_anteriores: false,
      });
      const pedidos = (r.data as { pedidos: { creado_en: string }[] }).pedidos;
      expect(pedidos.length).toBeLessThanOrEqual(10);
      const tiempos = pedidos.map((p) => ms(p.creado_en)!);
      expect(tiempos).toEqual([...tiempos].sort((x, y) => y - x));

      // La invitada: quien recibe, el correo y el teléfono del pedido, y solo su pedido.
      const convInv = await sembrarConversacion({ pedidoId: invitada.id }, c);
      const {
        rows: [pi],
      } = await c.query(
        `select nullif(btrim(direccion_envio->>'nombre_destinatario'), '') as nombre, email, telefono, numero,
                estado::text as estado
           from public.pedidos where id = $1`,
        [invitada.id],
      );
      const ri = (await panel<Record<string, unknown>>(c, "conversacion_panel", { p_id: convInv })).data!;
      expect(ri.clienta).toEqual({
        nombre: pi.nombre,
        email: pi.email,
        telefono: pi.telefono,
        cliente_id: null,
        invitada: true,
      });
      expect(ri.pedidos).toEqual([
        { id: invitada.id, numero: pi.numero, estado: pi.estado, creado_en: expect.any(String) },
      ]);
      expect(ri.mensajes).toEqual([]);

      // Páginas de 50, como mensajes_clienta.
      await c.query(
        `insert into public.mensajes (conversacion_id, autor, texto)
         select $1, 'clienta', 'Mensaje ' || g from generate_series(1, 60) g`,
        [convInv],
      );
      const todos = (await mensajesDe(convInv, c)).map((m) => m.id);
      const pag = async (args: Record<string, unknown>) => {
        const x = (
          await panel<{ mensajes: { id: number }[]; hay_anteriores: boolean }>(c, "conversacion_panel", {
            p_id: convInv,
            ...args,
          })
        ).data!;
        return { ids: x.mensajes.map((m) => m.id), hay: x.hay_anteriores };
      };
      expect(await pag({})).toEqual({ ids: todos.slice(10), hay: true });
      expect(await pag({ p_antes_id: todos[10] })).toEqual({ ids: todos.slice(0, 10), hay: false });
      expect(await pag({ p_desde_id: todos[49], p_antes_id: todos[1] })).toEqual({ ids: todos.slice(50), hay: false });

      expect((await panel(c, "conversacion_panel", { p_id: randomUUID() })).error).toMatch(/CHAT_NO_EXISTE/);
      expect((await panel(c, "conversacion_panel", { p_id: conv }, almacen)).error).toMatch(/ROL_INSUFICIENTE/);
    });
  }, 120_000);

  it("mensajes_de_pedido_panel: de cuenta, los marcados con ese pedido; de invitada, todos; del más nuevo al más viejo, de 1 a 20", async () => {
    const p1 = await pedidoConToken({ sb: ana.sb });
    const p2 = await pedidoConToken({ sb: ana.sb });
    const invitada = await pedidoConToken();
    await enTransaccion(async (c) => {
      const leer = (pedido: string, limite: number | null = null, quien: UsuarioPrueba = jefa) =>
        panel<{ conversacion_id: string | null; mensajes: { id: number }[] }>(
          c,
          "mensajes_de_pedido_panel",
          { p_pedido_id: pedido, p_limite: limite },
          quien,
        );
      const vacio = { conversacion_id: null, mensajes: [] };
      expect((await leer(p1.id)).data).toEqual(vacio);
      expect((await leer(randomUUID())).data).toEqual(vacio);
      expect((await leer(invitada.id)).data).toEqual(vacio);

      const conv = await sembrarConversacion({ clienteId: ana.clienteId! }, c);
      const a = await sembrarMensaje(
        { conversacionId: conv, autor: "clienta", texto: "Sobre el primero", pedidoId: p1.id },
        c,
      );
      const b = await sembrarMensaje(
        { conversacionId: conv, autor: "tienda", texto: "Ya va", pedidoId: p1.id, personalId: jefaId },
        c,
      );
      await sembrarFoto({ conversacionId: conv, mensajeId: b, subidaPor: "tienda" }, c);
      await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Sobre el segundo", pedidoId: p2.id }, c);
      await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Sin pedido" }, c);
      expect((await leer(p1.id)).data).toEqual({
        conversacion_id: conv,
        mensajes: [
          { id: b, autor: "tienda", personal_nombre: jefaNombre, texto: "Ya va", creado_en: expect.any(String), fotos: 1 },
          {
            id: a,
            autor: "clienta",
            personal_nombre: null,
            texto: "Sobre el primero",
            creado_en: expect.any(String),
            fotos: 0,
          },
        ],
      });
      const idsDe = async (pedido: string, limite: number | null) =>
        (await leer(pedido, limite)).data!.mensajes.map((m) => m.id);
      expect(await idsDe(p1.id, 1)).toEqual([b]);
      expect(await idsDe(p1.id, 0)).toEqual([b]);

      const convInv = await sembrarConversacion({ pedidoId: invitada.id }, c);
      await c.query(
        `insert into public.mensajes (conversacion_id, autor, texto)
         select $1, 'clienta', 'Mensaje ' || g from generate_series(1, 25) g`,
        [convInv],
      );
      const todos = (await mensajesDe(convInv, c)).map((m) => m.id).reverse();
      expect(await idsDe(invitada.id, null)).toEqual(todos.slice(0, 5));
      expect(await idsDe(invitada.id, 50)).toEqual(todos.slice(0, 20));
      expect((await leer(p1.id, null, almacen)).error).toMatch(/ROL_INSUFICIENTE/);
    });
  }, 120_000);
});
```

En `saskesita/tests/rls/chat.test.ts`, al final del archivo se agrega:

```ts

/** Las nueve del personal (5.2, 14 a 22), en el orden de la tabla. */
const FUNCIONES_PERSONAL = [
  "public.bandeja_mensajes_panel(text,text,integer)",
  "public.conversacion_panel(uuid,bigint,bigint)",
  "public.enviar_mensaje_panel(uuid,uuid,text,uuid[],bigint)",
  "public.abrir_conversacion_panel(uuid,uuid)",
  "public.marcar_leida_panel(uuid,bigint)",
  "public.resolver_conversacion_panel(uuid)",
  "public.autorizar_foto_panel(uuid,text,integer)",
  "public.registrar_foto_panel(uuid,text,text)",
  "public.mensajes_de_pedido_panel(uuid,integer)",
];
const LECTURAS_PERSONAL = new Set([
  "public.bandeja_mensajes_panel(text,text,integer)",
  "public.conversacion_panel(uuid,bigint,bigint)",
  "public.mensajes_de_pedido_panel(uuid,integer)",
]);

describe.skipIf(!HAY_DB)("RLS · chat (0053): las nueve del personal y las internas (P1·T4)", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;
  let ana: UsuarioPrueba;

  beforeAll(async () => {
    [jefa, aux, almacen, ana] = await Promise.all([
      crearAdmin(),
      crearAdmin("auxiliar"),
      crearAdmin("almacen"),
      crearUsuario(),
    ]);
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("authenticated las ejecuta (revisan el rol adentro); anon y el service role no; security definer y search_path vacío", async () => {
    expect(await atributos(FUNCIONES_PERSONAL)).toEqual(
      FUNCIONES_PERSONAL.map((firma) => ({
        firma,
        definer: true,
        vol: LECTURAS_PERSONAL.has(firma) ? "s" : "v",
        config: ['search_path=""'],
        anon: false,
        autenticada: true,
        servidor: false,
      })),
    );
  });

  it("las siete internas no las ejecuta nadie, ni el service role", async () => {
    const internas = [
      "public._mensajes_inmutables()",
      "public._chat_texto(text)",
      "public._chat_crear_conversacion(uuid,uuid)",
      "public._chat_conversacion_clienta(text,text,uuid,boolean)",
      "public._chat_fotos_vivas(uuid)",
      "public._chat_sin_leer_desde(uuid,text,bigint)",
      "public._chat_registrar_mensaje(uuid,text,uuid,uuid,uuid,text,uuid[],bigint)",
    ];
    const filas = await atributos(internas);
    expect(filas.map((f) => [f.firma, f.anon, f.autenticada, f.servidor])).toEqual(
      internas.map((firma) => [firma, false, false, false]),
    );
  });

  it("por la API: anon y el service role reciben permission denied; la clienta y el almacén, ROL_INSUFICIENTE; la administradora y la auxiliar leen", async () => {
    const args = { p_filtro: "todas", p_q: null, p_pagina: 1 };
    for (const sb of [anonimo(), admin()]) {
      const r = await sb.rpc("bandeja_mensajes_panel", args);
      expect(r.error?.message ?? "").toMatch(/permission denied/i);
    }
    for (const quien of [ana, almacen]) {
      const r = await quien.sb.rpc("bandeja_mensajes_panel", args);
      expect(r.error?.message ?? "").toMatch(/ROL_INSUFICIENTE/);
    }
    for (const quien of [jefa, aux]) {
      const r = await quien.sb.rpc("bandeja_mensajes_panel", args);
      expect(r.error, r.error?.message).toBeNull();
      expect(r.data).toEqual({ total: expect.any(Number), filas: expect.any(Array) });
    }
  }, 60_000);
});
```

- [ ] **Step 3: Correrlas y verlas fallar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project integracion tests/integracion/chat.test.ts
# Esperado: las 27 de P1·T1 a T3 PASS; las 8 de P1·T4 FAIL:
# function public.enviar_mensaje_panel(...) does not exist (o «Could not find the function» por la API).
npx vitest run --project rls tests/rls/chat.test.ts
# Esperado: las 9 de P1·T1 y T3 PASS; de las 3 de P1·T4, la de las internas PASS y las otras 2 FAIL.
```

- [ ] **Step 4: Escribir §5 en la migración y aplicarla dos veces**

En `saskesita/supabase/migrations/0053_chat.sql`, inmediatamente antes de la línea `-- ── Cierre`, insertar (con una línea en blanco al final, antes de la marca):

```sql
-- ── §5 · Funciones del personal
create or replace function public.bandeja_mensajes_panel(p_filtro text default 'todas', p_q text default null,
                                                         p_pagina integer default 1)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_filtro  text := case when p_filtro in ('sin_contestar', 'resueltas') then p_filtro else 'todas' end;
  v_q       text := btrim(coalesce(p_q, ''));
  v_desde   integer := (greatest(coalesce(p_pagina, 1), 1) - 1) * 25;
  v_toks    text[] := '{}';
  v_exacto  text;
  v_digitos text;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if v_q <> '' then
    -- Las palabras, como buscar_pedidos_panel (0051 §1): minúsculas, sin acentos y lo demás a espacio.
    v_toks := array_remove(string_to_array(
                btrim(regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary, v_q)),
                                     '[^a-z0-9]+', ' ', 'g')), ' '), '');
    -- Un número de pedido, con la regla de _acceso_pedido: en mayúsculas y sin espacios.
    v_exacto := upper(regexp_replace(v_q, '\s+', '', 'g'));
    if v_exacto ~ '^(SK-?|#)?[0-9]+$' then
      v_digitos := nullif(ltrim(regexp_replace(v_exacto, '[^0-9]', '', 'g'), '0'), '');
    end if;
  end if;

  return (
    with base as (
      select c.id, c.cliente_id, c.pedido_id, c.estado, c.ultimo_autor, c.ultimo_mensaje_en, c.esperando_desde,
             c.tienda_sin_leer_desde,
             case when c.cliente_id is not null then nullif(btrim(cl.nombre), '')
                  else nullif(btrim(pinv.direccion_envio->>'nombre_destinatario'), '') end as nombre,
             coalesce(cl.email, pinv.email) as email,
             pinv.numero as numero_invitada
        from public.conversaciones c
        left join public.clientes cl on cl.id = c.cliente_id
        left join public.pedidos pinv on pinv.id = c.pedido_id
       where c.ultimo_mensaje_en is not null
         and case v_filtro
               when 'sin_contestar' then c.esperando_desde is not null
               when 'resueltas' then c.estado = 'resuelta'
               else true
             end
    ),
    elegidas as (
      select b.*
        from base b
       where v_q = ''
          -- Cada palabra, al principio de una palabra del nombre o del correo.
          or (cardinality(v_toks) > 0
              and not exists (
                select 1 from unnest(v_toks) as k(t)
                 where strpos(' ' || btrim(regexp_replace(
                                lower(extensions.unaccent('extensions.unaccent'::regdictionary,
                                                          concat_ws(' ', b.nombre, b.email))),
                                '[^a-z0-9]+', ' ', 'g')),
                              ' ' || k.t) = 0))
          -- Un número: la conversación de esa invitada o la de la cuenta dueña del pedido.
          or (v_digitos is not null and exists (
                select 1 from public.pedidos pe
                 where pe.eliminado_en is null
                   and pe.numero in (v_exacto,
                                     'SK-' || lpad(v_digitos, greatest(5, length(v_digitos)), '0'),
                                     '#' || v_digitos)
                   and (pe.id = b.pedido_id or pe.cliente_id = b.cliente_id)))
    ),
    numeradas as (
      select e.*,
             row_number() over (
               order by case when v_filtro <> 'resueltas' then e.esperando_desde is null end,
                        case when v_filtro <> 'resueltas' then e.esperando_desde end,
                        case when v_filtro <> 'sin_contestar' then e.ultimo_mensaje_en end desc,
                        e.id) as n
        from elegidas e
    )
    select jsonb_build_object(
             'total', (select count(*)::int from numeradas),
             'filas', coalesce((
               select jsonb_agg(jsonb_build_object(
                        'id', x.id,
                        'nombre', x.nombre,
                        'invitada', x.pedido_id is not null,
                        'pedido_numero', coalesce(x.numero_invitada, (
                          select pe.numero
                            from public.mensajes m join public.pedidos pe on pe.id = m.pedido_id
                           where m.conversacion_id = x.id and m.pedido_id is not null
                           order by m.id desc limit 1)),
                        'extracto', coalesce(left(u.texto, 80), ''),
                        'fotos', (select count(*)::int from public.mensajes_fotos f where f.mensaje_id = u.id),
                        'ultimo_autor', x.ultimo_autor,
                        'ultimo_mensaje_en', x.ultimo_mensaje_en,
                        'esperando_desde', x.esperando_desde,
                        'sin_leer', x.tienda_sin_leer_desde is not null,
                        'estado', x.estado)
                      order by x.n)
                 from numeradas x
                 left join lateral (select m.id, m.texto from public.mensajes m
                                     where m.conversacion_id = x.id order by m.id desc limit 1) u on true
                where x.n > v_desde and x.n <= v_desde + 25), '[]'::jsonb))
  );
end;
$$;
revoke all on function public.bandeja_mensajes_panel(text, text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.bandeja_mensajes_panel(text, text, integer) to authenticated;
comment on function public.bandeja_mensajes_panel(text, text, integer) is
  '0053: la bandeja de mensajes del panel: filtro, orden, búsqueda por nombre, correo o número y páginas de 25.';

create or replace function public.conversacion_panel(p_id uuid, p_desde_id bigint default null,
                                                     p_antes_id bigint default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_c   public.conversaciones%rowtype;
  v_ids bigint[];
  v_hay boolean := false;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  select c.* into v_c from public.conversaciones c where c.id = p_id;
  if not found then
    raise exception 'CHAT_NO_EXISTE';
  end if;

  -- Las páginas de mensajes_clienta: 50, ascendentes; gana p_desde_id.
  if p_desde_id is not null then
    select coalesce(array_agg(x.id order by x.id), '{}') into v_ids
      from (select m.id from public.mensajes m
             where m.conversacion_id = p_id and m.id > p_desde_id
             order by m.id limit 50) x;
  else
    select coalesce(array_agg(x.id order by x.id), '{}') into v_ids
      from (select m.id from public.mensajes m
             where m.conversacion_id = p_id and (p_antes_id is null or m.id < p_antes_id)
             order by m.id desc limit 50) x;
    v_hay := cardinality(v_ids) > 0
             and exists (select 1 from public.mensajes m where m.conversacion_id = p_id and m.id < v_ids[1]);
  end if;

  return jsonb_build_object(
    'conversacion', jsonb_build_object(
      'id', v_c.id,
      'estado', v_c.estado,
      'resuelta_en', v_c.resuelta_en,
      'resuelta_por_nombre', (select ua.nombre from public.usuarios_admin ua where ua.id = v_c.resuelta_por),
      'creada_en', v_c.creada_en,
      'ultimo_mensaje_en', v_c.ultimo_mensaje_en,
      'ultimo_autor', v_c.ultimo_autor,
      'esperando_desde', v_c.esperando_desde,
      'sin_leer', v_c.tienda_sin_leer_desde is not null,
      'tienda_leyo_hasta', v_c.tienda_leyo_hasta,
      'fotos_usadas', public._chat_fotos_vivas(v_c.id)),
    'clienta', case
      when v_c.cliente_id is not null then
        (select jsonb_build_object('nombre', nullif(btrim(cl.nombre), ''), 'email', cl.email,
                                   'telefono', cl.telefono, 'cliente_id', cl.id, 'invitada', false)
           from public.clientes cl where cl.id = v_c.cliente_id)
      else
        (select jsonb_build_object('nombre', nullif(btrim(pe.direccion_envio->>'nombre_destinatario'), ''),
                                   'email', pe.email, 'telefono', pe.telefono, 'cliente_id', null,
                                   'invitada', true)
           from public.pedidos pe where pe.id = v_c.pedido_id)
    end,
    'pedidos', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'numero', x.numero, 'estado', x.estado,
                                          'creado_en', x.creado_en)
                       order by x.creado_en desc, x.id desc)
        from (select pe.id, pe.numero, pe.estado, pe.creado_en
                from public.pedidos pe
               where (v_c.cliente_id is not null and pe.cliente_id = v_c.cliente_id and pe.eliminado_en is null)
                  or (v_c.pedido_id is not null and pe.id = v_c.pedido_id)
               order by pe.creado_en desc, pe.id desc
               limit 10) x), '[]'::jsonb),
    'mensajes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id,
               'autor', m.autor,
               'personal_nombre', ua.nombre,
               'texto', m.texto,
               'creado_en', m.creado_en,
               'pedido_id', m.pedido_id,
               'pedido_numero', pe.numero,
               'fotos', coalesce((select jsonb_agg(f.id order by f.subida_en, f.id)
                                    from public.mensajes_fotos f where f.mensaje_id = m.id), '[]'::jsonb))
             order by m.id)
        from public.mensajes m
        left join public.usuarios_admin ua on ua.id = m.personal_id
        left join public.pedidos pe on pe.id = m.pedido_id
       where m.conversacion_id = p_id and m.id = any(v_ids)), '[]'::jsonb),
    'hay_anteriores', v_hay);
end;
$$;
revoke all on function public.conversacion_panel(uuid, bigint, bigint) from public, anon, authenticated, service_role;
grant execute on function public.conversacion_panel(uuid, bigint, bigint) to authenticated;
comment on function public.conversacion_panel(uuid, bigint, bigint) is
  '0053: una conversación para el panel: la clienta, sus pedidos y una página de mensajes; no marca leído.';

create or replace function public.enviar_mensaje_panel(p_conversacion_id uuid, p_pedido_id uuid, p_texto text,
                                                       p_fotos uuid[], p_visto_hasta bigint)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c public.conversaciones%rowtype;
  v_r jsonb;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    raise exception 'CHAT_NO_DISPONIBLE';
  end if;
  select c.* into v_c from public.conversaciones c where c.id = p_conversacion_id;
  if not found then
    raise exception 'CHAT_NO_EXISTE';
  end if;
  -- El pedido marcado: de esa cuenta y sin borrar, o el de la invitada.
  if p_pedido_id is not null and not exists (
       select 1 from public.pedidos pe
        where pe.id = p_pedido_id
          and ((v_c.cliente_id is not null and pe.cliente_id = v_c.cliente_id and pe.eliminado_en is null)
               or (v_c.pedido_id is not null and pe.id = v_c.pedido_id))) then
    raise exception 'CHAT_PEDIDO_AJENO';
  end if;
  v_r := public._chat_registrar_mensaje(
           p_conversacion_id, 'tienda',
           (select ua.id from public.usuarios_admin ua
             where ua.auth_user_id = (select auth.uid()) and ua.activo limit 1),
           null, p_pedido_id, p_texto, p_fotos, p_visto_hasta);
  if not (v_r->>'ok')::boolean then
    raise exception '%', v_r->>'error';
  end if;
  return (v_r->>'mensaje_id')::bigint;
end;
$$;
revoke all on function public.enviar_mensaje_panel(uuid, uuid, text, uuid[], bigint)
  from public, anon, authenticated, service_role;
grant execute on function public.enviar_mensaje_panel(uuid, uuid, text, uuid[], bigint) to authenticated;
comment on function public.enviar_mensaje_panel(uuid, uuid, text, uuid[], bigint) is
  '0053: la tienda contesta: revisa el pedido marcado y registra el mensaje con la persona que escribe.';

create or replace function public.abrir_conversacion_panel(p_cliente_id uuid, p_pedido_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cliente uuid;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    raise exception 'CHAT_NO_DISPONIBLE';
  end if;
  if p_pedido_id is not null then
    select pe.cliente_id into v_cliente from public.pedidos pe where pe.id = p_pedido_id and pe.eliminado_en is null;
    if not found then
      raise exception 'PEDIDO_INEXISTENTE';
    end if;
    if v_cliente is not null then
      -- De cuenta: la conversación de su cuenta.
      if p_cliente_id is not null and p_cliente_id <> v_cliente then
        raise exception 'CHAT_PEDIDO_AJENO';
      end if;
      return public._chat_crear_conversacion(v_cliente, null);
    end if;
    -- De invitada: la del pedido.
    if p_cliente_id is not null then
      raise exception 'CHAT_PEDIDO_AJENO';
    end if;
    return public._chat_crear_conversacion(null, p_pedido_id);
  end if;
  if p_cliente_id is null or not exists (select 1 from public.clientes cl where cl.id = p_cliente_id) then
    raise exception 'CHAT_NO_EXISTE';
  end if;
  return public._chat_crear_conversacion(p_cliente_id, null);
end;
$$;
revoke all on function public.abrir_conversacion_panel(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.abrir_conversacion_panel(uuid, uuid) to authenticated;
comment on function public.abrir_conversacion_panel(uuid, uuid) is
  '0053: la conversación de una cuenta o de un pedido de invitada para «Escribirle a la clienta»; la crea si no existe.';

create or replace function public.marcar_leida_panel(p_conversacion_id uuid, p_hasta_id bigint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_leyo bigint;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  select c.tienda_leyo_hasta into v_leyo from public.conversaciones c where c.id = p_conversacion_id for update;
  if not found then
    return;
  end if;
  v_leyo := greatest(v_leyo, least(coalesce(p_hasta_id, 0),
                                   coalesce((select max(m.id) from public.mensajes m
                                              where m.conversacion_id = p_conversacion_id), 0)));
  update public.conversaciones c
     set tienda_leyo_hasta = v_leyo,
         tienda_sin_leer_desde = public._chat_sin_leer_desde(c.id, 'clienta', v_leyo)
   where c.id = p_conversacion_id;
end;
$$;
revoke all on function public.marcar_leida_panel(uuid, bigint) from public, anon, authenticated, service_role;
grant execute on function public.marcar_leida_panel(uuid, bigint) to authenticated;
comment on function public.marcar_leida_panel(uuid, bigint) is
  '0053: mueve el lado de la tienda de lo leído (6.2); con la tienda apagada también.';

create or replace function public.resolver_conversacion_panel(p_conversacion_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_estado text;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  select c.estado into v_estado from public.conversaciones c where c.id = p_conversacion_id for update;
  if not found then
    raise exception 'CHAT_NO_EXISTE';
  end if;
  if v_estado = 'resuelta' then
    return;
  end if;
  update public.conversaciones c
     set estado = 'resuelta',
         resuelta_en = now(),
         resuelta_por = (select ua.id from public.usuarios_admin ua
                          where ua.auth_user_id = (select auth.uid()) and ua.activo limit 1),
         esperando_desde = null
   where c.id = p_conversacion_id;
end;
$$;
revoke all on function public.resolver_conversacion_panel(uuid) from public, anon, authenticated, service_role;
grant execute on function public.resolver_conversacion_panel(uuid) to authenticated;
comment on function public.resolver_conversacion_panel(uuid) is
  '0053: marca una conversación como resuelta (6.2); un mensaje nuevo de la clienta la reabre.';

create or replace function public.autorizar_foto_panel(p_conversacion_id uuid, p_mime text, p_tamano integer)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ruta text;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    raise exception 'CHAT_NO_DISPONIBLE';
  end if;
  if p_mime is null or p_mime not in ('image/jpeg', 'image/png', 'image/webp')
     or p_tamano is null or p_tamano not between 1 and 5242880 then
    raise exception 'CHAT_FOTO_INVALIDA';
  end if;
  perform 1 from public.conversaciones c where c.id = p_conversacion_id for update;
  if not found then
    raise exception 'CHAT_NO_EXISTE';
  end if;
  if public._chat_fotos_vivas(p_conversacion_id) >= 50 then
    raise exception 'CHAT_FOTOS_TOPE';
  end if;
  -- Sin cuota diaria: la de la sección 10 es de las clientas.
  v_ruta := p_conversacion_id || '/' || gen_random_uuid() || '.'
            || case p_mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' else 'webp' end;
  insert into public.mensajes_fotos (conversacion_id, ruta, mime, tamano_bytes, subida_por, personal_id)
  values (p_conversacion_id, v_ruta, p_mime, 5242880, 'tienda',
          (select ua.id from public.usuarios_admin ua
            where ua.auth_user_id = (select auth.uid()) and ua.activo limit 1));
  return v_ruta;
end;
$$;
revoke all on function public.autorizar_foto_panel(uuid, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.autorizar_foto_panel(uuid, text, integer) to authenticated;
comment on function public.autorizar_foto_panel(uuid, text, integer) is
  '0053: autoriza una foto de la tienda (tipo, tamaño y tope de 50) y regresa la ruta donde subirla.';

create or replace function public.registrar_foto_panel(p_conversacion_id uuid, p_ruta text, p_sha256 text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_foto public.mensajes_fotos%rowtype;
  v_obj  record;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    raise exception 'CHAT_NO_DISPONIBLE';
  end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'CHAT_FOTO_INVALIDA';
  end if;
  select f.* into v_foto
    from public.mensajes_fotos f
   where f.ruta = p_ruta
     and f.conversacion_id = p_conversacion_id
     and f.subida_por = 'tienda'
     and f.sha256 is null
     and f.mensaje_id is null
     and f.subida_en >= now() - interval '24 hours'
     for update;
  if not found then
    raise exception 'CHAT_FOTO_VENCIDA';
  end if;
  select o.metadata->>'mimetype' as mime, (o.metadata->>'size')::bigint as tamano
    into v_obj
    from storage.objects o
   where o.bucket_id = 'mensajes' and o.name = p_ruta;
  if not found or v_obj.mime is distinct from v_foto.mime
     or v_obj.tamano is null or v_obj.tamano not between 1 and 5242880 then
    raise exception 'CHAT_FOTO_INVALIDA';
  end if;
  update public.mensajes_fotos f set sha256 = p_sha256, tamano_bytes = v_obj.tamano where f.id = v_foto.id;
  return v_foto.id;
end;
$$;
revoke all on function public.registrar_foto_panel(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.registrar_foto_panel(uuid, text, text) to authenticated;
comment on function public.registrar_foto_panel(uuid, text, text) is
  '0053: confirma una foto autorizada de la tienda con su huella, si el archivo del depósito es correcto.';

create or replace function public.mensajes_de_pedido_panel(p_pedido_id uuid, p_limite integer default 5)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cliente  uuid;
  v_existe boolean;
  v_conv   uuid;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  select true, pe.cliente_id into v_existe, v_cliente from public.pedidos pe where pe.id = p_pedido_id;
  if v_existe then
    if v_cliente is not null then
      select c.id into v_conv from public.conversaciones c where c.cliente_id = v_cliente;
    else
      select c.id into v_conv from public.conversaciones c where c.pedido_id = p_pedido_id;
    end if;
  end if;
  if v_conv is null then
    return jsonb_build_object('conversacion_id', null, 'mensajes', '[]'::jsonb);
  end if;
  -- De cuenta, solo los marcados con este pedido; de invitada, todos los de su conversación.
  return jsonb_build_object(
    'conversacion_id', v_conv,
    'mensajes', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'autor', x.autor, 'personal_nombre', x.personal_nombre,
                                          'texto', x.texto, 'creado_en', x.creado_en, 'fotos', x.fotos)
                       order by x.id desc)
        from (select m.id, m.autor, ua.nombre as personal_nombre, m.texto, m.creado_en,
                     (select count(*)::int from public.mensajes_fotos f where f.mensaje_id = m.id) as fotos
                from public.mensajes m
                left join public.usuarios_admin ua on ua.id = m.personal_id
               where m.conversacion_id = v_conv
                 and (v_cliente is null or m.pedido_id = p_pedido_id)
               order by m.id desc
               limit least(greatest(coalesce(p_limite, 5), 1), 20)) x), '[]'::jsonb));
end;
$$;
revoke all on function public.mensajes_de_pedido_panel(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.mensajes_de_pedido_panel(uuid, integer) to authenticated;
comment on function public.mensajes_de_pedido_panel(uuid, integer) is
  '0053: los últimos mensajes sobre un pedido para su ficha del panel: de cuenta, los marcados; de invitada, todos.';

```

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql
# Esperado, las dos veces: sin ERROR, termina en NOTIFY y COMMIT.
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like '\_chat\_%' or p.proname = '_mensajes_inmutables' or p.proname in ('mensajes_clienta','enviar_mensaje_clienta','autorizar_foto_clienta','registrar_foto_clienta','marcar_leida_clienta','foto_clienta','bandeja_mensajes_panel','conversacion_panel','enviar_mensaje_panel','abrir_conversacion_panel','marcar_leida_panel','resolver_conversacion_panel','autorizar_foto_panel','registrar_foto_panel','mensajes_de_pedido_panel'))"
# Esperado: 22 (las funciones nuevas de la Parte 1, sin sobrecargas).
```

- [ ] **Step 5: Los tipos de las nueve**

En `saskesita/src/types/supabase.ts`, cada bloque inmediatamente antes de la línea que empieza con su ancla. Donde P1·T3 ya escribió sobre la misma ancla, el bloque nuevo va debajo del de P1·T3 (que también queda justo encima del ancla).

Antes de `      adjuntar_comprobante_panel:`:

```ts
      abrir_conversacion_panel: {
        Args: { p_cliente_id: string; p_pedido_id: string }
        Returns: string
      }
```

Antes de `      autorizar_subida_comprobante:` (debajo de `autorizar_foto_clienta`):

```ts
      autorizar_foto_panel: {
        Args: { p_conversacion_id: string; p_mime: string; p_tamano: number }
        Returns: string
      }
```

Antes de `      buscar_catalogo:`:

```ts
      bandeja_mensajes_panel: {
        Args: { p_filtro?: string; p_pagina?: number; p_q?: string }
        Returns: Json
      }
```

Antes de `      corregir_correo_pedido:`:

```ts
      conversacion_panel: {
        Args: { p_antes_id?: number; p_desde_id?: number; p_id: string }
        Returns: Json
      }
```

Antes de `      es_admin:` (debajo de `enviar_mensaje_clienta`):

```ts
      enviar_mensaje_panel: {
        Args: {
          p_conversacion_id: string
          p_fotos: string[]
          p_pedido_id: string
          p_texto: string
          p_visto_hasta: number
        }
        Returns: number
      }
```

Antes de `      marcar_preventa_lista:` (debajo de `marcar_leida_clienta`):

```ts
      marcar_leida_panel: {
        Args: { p_conversacion_id: string; p_hasta_id: number }
        Returns: undefined
      }
```

Antes de `      mi_pedido:` (debajo de `mensajes_clienta`):

```ts
      mensajes_de_pedido_panel: {
        Args: { p_limite?: number; p_pedido_id: string }
        Returns: Json
      }
```

Antes de `      registrar_llegada: {` (debajo de `registrar_foto_clienta`):

```ts
      registrar_foto_panel: {
        Args: { p_conversacion_id: string; p_ruta: string; p_sha256: string }
        Returns: string
      }
```

Antes de `      resumen_diario_tienda:`:

```ts
      resolver_conversacion_panel: {
        Args: { p_conversacion_id: string }
        Returns: undefined
      }
```

Comparar con `gen types` (G7), sin tocar el repo:

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
npx supabase gen types typescript --local > /private/tmp/claude-503/s/627131783102/scratchpad/tipos-p1t4.ts
for f in abrir_conversacion_panel autorizar_foto_panel bandeja_mensajes_panel conversacion_panel enviar_mensaje_panel marcar_leida_panel mensajes_de_pedido_panel registrar_foto_panel resolver_conversacion_panel; do
  diff <(awk -v f="      $f: {" '$0==f{p=1} p{print} p&&/^      }$/{exit}' /private/tmp/claude-503/s/627131783102/scratchpad/tipos-p1t4.ts) \
       <(awk -v f="      $f: {" '$0==f{p=1} p{print} p&&/^      }$/{exit}' src/types/supabase.ts) && echo "$f igual"
done
# Esperado: las nueve «igual». Si una no, se copia la forma de gen types.
diff <(sed -n '/^    Functions: {$/,/^    Enums: {$/p' /private/tmp/claude-503/s/627131783102/scratchpad/tipos-p1t4.ts) \
     <(sed -n '/^    Functions: {$/,/^    Enums: {$/p' src/types/supabase.ts) && echo "Functions igual"
# Esperado: «Functions igual» (las 21 de la Parte 1 en su lugar y nada más cambió).
```

- [ ] **Step 6: Correr todo y verlo pasar**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx vitest run --project integracion tests/integracion/chat.test.ts tests/integracion/chat-limites.test.ts tests/integracion/chat-texto-gemela.test.ts
# Esperado: PASS (35 en chat.test.ts, 5 en chat-limites.test.ts y 3 en la gemela).
npx vitest run --project rls tests/rls/chat.test.ts tests/rls/funciones-servidor.test.ts
# Esperado: PASS (12 en chat.test.ts; funciones-servidor sin cambios en sus cuentas).
npx vitest run --project unit tests/unit/errores-codigos.test.ts tests/unit/errores-codigos-sql.test.ts tests/unit/chat-reglas.test.ts
# Esperado: PASS (ROL_INSUFICIENTE y PEDIDO_INEXISTENTE ya existían en codigos.ts).
npx tsc --noEmit
# Esperado: sin errores.
npx eslint tests/helpers/chat.ts tests/integracion/chat.test.ts tests/rls/chat.test.ts
# Esperado: sin errores.
```

- [ ] **Step 7: Commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/supabase/migrations/0053_chat.sql saskesita/src/types/supabase.ts \
  saskesita/tests/integracion/chat.test.ts saskesita/tests/rls/chat.test.ts saskesita/tests/helpers/chat.ts
git commit -m "$(cat <<'EOF'
feat(0053): las nueve funciones del personal

§5 de la 0053: bandeja_mensajes_panel, conversacion_panel,
enviar_mensaje_panel, abrir_conversacion_panel, marcar_leida_panel,
resolver_conversacion_panel, autorizar_foto_panel, registrar_foto_panel y
mensajes_de_pedido_panel, para la administradora y la auxiliar. Con la
tienda apagada, las cuatro que escriben dan CHAT_NO_DISPONIBLE y las
demás funcionan. Suma sus tipos, subirFotoPanel y sus pruebas.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

### Task 5: Cierre de la parte: la 0053 dos veces con psql, la pila desde cero y la regresión (G15)

**Files:**
- Ninguno nuevo. Solo cambia algo si la regresión encuentra un fallo; entonces se arregla en el archivo de la Parte 1 que lo causa (los de las tareas 1 a 4) y se dice en el commit.

**Interfaces:**
- Consumes: todo lo de P1·T1 a T4.
- Produces: la base de la 0053 §1–§5 lista para las partes 2 a 7, con la pila local recién hecha y sembrada.

- [ ] **Step 1: La pila del worktree y la 0053 dos veces sobre la base actual**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx supabase status
# Esperado: API en 127.0.0.1:54331, base en 127.0.0.1:54332 y Mailpit en 54334 (G8). Si sale otro puerto, se para aquí.
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0053_chat.sql
# Esperado, las dos veces: sin ERROR, termina en NOTIFY y COMMIT.
grep -c "^-- ── §" supabase/migrations/0053_chat.sql
# Esperado: 5 (§1 a §5; P2 suma §6 a §9).
grep -n "^-- ── " supabase/migrations/0053_chat.sql
# Esperado, en este orden: §1, §2, §3, §4, §5 y Cierre.
tail -3 supabase/migrations/0053_chat.sql
# Esperado:
# notify pgrst, 'reload schema';
#
# commit;
```

- [ ] **Step 2: La pila desde cero y la siembra**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx supabase db reset
# Esperado: aplica 0001 a 0053 sin error y termina en «Finished supabase db reset».
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select public.version_esquema(), coalesce((public._config('pedido_confiable')->>'activo')::boolean, false), (select count(*) from storage.buckets where id = 'mensajes')"
# Esperado: 36|f|1 (G6: la tienda sigue apagada y el esquema en 36).
node scripts/sembrar-qa.mjs
# Esperado: termina sin error.
npx playwright test -c playwright.fase7a.config.ts --project setup
# Esperado: el proyecto setup pasa.
```

- [ ] **Step 3: La regresión**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
export PATH=/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:$PATH
npx tsc --noEmit
# Esperado: sin errores.
npm run lint
# Esperado: sin errores.
npm run test:ci
# Esperado: PASS (unit y contract), con chat-reglas.test.ts, errores-codigos.test.ts y errores-codigos-sql.test.ts.
npm run test:db
# Esperado: PASS (integracion y rls), con chat.test.ts (35), chat-limites.test.ts (5), chat-texto-gemela.test.ts (3),
# rls/chat.test.ts (12) y rls/funciones-servidor.test.ts.
```

La Parte 1 no tiene specs de Playwright propias ni pruebas con `PRUEBA_ENCENDIDO=1` (G15 las pide a P2, P6 y P7).

Si algo falla:
- se arregla en el archivo de la Parte 1 que lo causa, siguiendo el ciclo de la tarea dueña (prueba que falla, cambio, prueba que pasa);
- si el cambio toca la 0053, se vuelve a correr el Step 1 (dos veces con psql) y el Step 3 completo.

- [ ] **Step 4: Commit, solo si algo cambió**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git status --short
# Si no sale nada: no hay commit y la parte termina aquí.
```

Si `git status --short` muestra archivos, se agregan por nombre, solo los de la Parte 1 que cambiaron (por ejemplo):

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/supabase/migrations/0053_chat.sql saskesita/tests/integracion/chat.test.ts
git commit -m "$(cat <<'EOF'
test(0053): ajustes del cierre de la Parte 1

La regresión de cierre (G15) de la base del chat: pila desde cero,
siembra, tsc, lint, test:ci y test:db. Aquí va qué falló y qué se
cambió para que pasara.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

(El cuerpo del mensaje se reescribe con lo que de verdad falló y se arregló; la lista de `git add` lleva solo los archivos que `git status --short` mostró.)

## Textos nuevos para el abogado

La Parte 1 no pinta pantallas: sus textos nuevos son los de los errores (`codigos.ts`, 5.7) y la firma de los mensajes de la tienda. La clienta los ve en el chat de «Mi pedido» y de «Mi cuenta → Mensajes» (P3); el personal, en el panel (P4).

| Código o lugar | Texto | Quién lo ve |
|---|---|---|
| `MENSAJE_INMUTABLE` | «Los mensajes no se pueden cambiar.» | nadie en el uso normal (solo si algo intenta editar un mensaje) |
| `CHAT_ESPERA` | «Espera unos minutos antes de mandar otro mensaje.» | clienta |
| `CHAT_MENSAJE_VACIO` | «Escribe un mensaje o agrega una foto.» | clienta y personal |
| `CHAT_TEXTO_LARGO` | «Tu mensaje pasa de 2,000 caracteres. Acórtalo o mándalo en dos partes.» | clienta y personal |
| `CHAT_FOTOS_MAXIMO` | «Puedes mandar hasta 3 fotos por mensaje.» | clienta y personal |
| `CHAT_FOTO_VENCIDA` | «No pudimos adjuntar tus fotos. Quítalas y vuelve a agregarlas.» | clienta y personal |
| `CHAT_NO_EXISTE` | «Esa conversación ya no existe. Recarga la página.» | clienta y personal |
| `CHAT_EN_TU_CUENTA` | «Este pedido es de una cuenta: escríbenos desde Mi cuenta → Mensajes.» | clienta |
| `CHAT_FOTOS_TOPE` | «Esta conversación ya tiene 50 fotos, el máximo. Puedes seguir escribiendo.» | clienta y personal |
| `CHAT_FOTO_INVALIDA` | «Esa foto no se pudo leer. Prueba con otra o con una captura de pantalla.» | clienta y personal |
| `CHAT_CUOTA_DIARIA` | «Por ahora no podemos recibir más fotos. Manda tu mensaje sin foto o inténtalo más tarde.» | clienta |
| `CHAT_PEDIDO_AJENO` | «Ese pedido no es de esta cuenta.» | clienta y personal |
| `CHAT_NO_DISPONIBLE` | «Los mensajes todavía no están disponibles. Escríbenos por WhatsApp.» | clienta y personal |
| Firma de los mensajes de la tienda (`mensajes_clienta`, campo `firma`) | «Saskesita» | clienta: nunca ve el nombre de quien contestó |

Todos son el texto literal de 5.7 (diseño 7.6). Ninguno lleva «app», «crédito», «garantía» ni «depósito» (`errores-codigos.test.ts`).

## Autorrevisión

| Lo que pide el diseño (o el contrato) | Dónde queda |
|---|---|
| 16.5 / 5.1: cabecera, `begin`, `lock_timeout` y `statement_timeout`, la guarda completa de 5.1 y el cierre (`notify` y `commit`) | Task 1, Step 5; Task 5, Step 1 (`tail -3` y las marcas en orden) |
| 6.1: las tres tablas literales, con sus CHECK, `unique`, llaves y cascadas | Task 1, Step 5 (§1); pruebas de Task 1 en `tests/integracion/chat.test.ts` (CHECK de `texto`, un dueño por conversación, fotos, cascada y `set null`) |
| 6.1: disparador `mensajes_inmutables` (el `set null` sí pasa) | Task 1, Step 5; prueba «MENSAJE_INMUTABLE» y la de `set null` del acceso |
| 5.1: los 10 índices con su nombre | Task 1, Step 5; Task 1, Step 6 (`36\|f\|10`) |
| 6.3: RLS, solo administradora y auxiliar leen; nadie escribe directo, ni el service role | Task 1, Step 5; `tests/rls/chat.test.ts` (P1·T1, 7 pruebas) |
| §2: depósito `mensajes` privado, 5 MB, jpeg/png/webp, una política de lectura del personal; sin insert/update/delete | Task 1, Step 5 (§2); `tests/rls/chat.test.ts` (depósito, firma, subir y borrar) |
| 5.12 y G22: limpieza del chat en `limpiarPorMarca` (depósito y las cuatro sentencias en orden) | Task 1, Step 7 |
| 7.1: `_chat_texto` literal y su gemela `normalizarTextoChat` | Task 2, Steps 1, 3 y 7; `chat-texto-gemela.test.ts` y `chat-reglas.test.ts` |
| 7.4: lo puro de `reglas.ts` (constantes, `RUTA_FOTO`, `UUID`, `normalizarTextoChat`, `largoChat`, `revisarMensaje`) y `tipos.ts` completo menos `MensajeConstancia` | Task 2, Step 3 |
| 7.1: `_chat_crear_conversacion` con `on conflict` y `select` aparte; 15.1 «dos conexiones crean a la vez» (cuenta e invitada) | Task 2, Step 7; `chat.test.ts` P1·T3, las dos pruebas de las dos conexiones |
| 15.1: «una invitada puede escribir en un pedido cancelado» | Task 3; `chat.test.ts` P1·T3, prueba del pedido cancelado |
| 5.3 n.º 4: `_chat_conversacion_clienta` (sesión, enlace, `SIN_ACCESO`, `CHAT_EN_TU_CUENTA`, crea solo si se pide) | Task 2, Step 7; prueba «_chat_conversacion_clienta» |
| 7.1: `_chat_fotos_vivas` y `_chat_sin_leer_desde` literales | Task 2, Step 7; prueba de las dos |
| 7.1 / 5.3 n.º 7: `_chat_registrar_mensaje`, pasos 1 a 8 y el orden de errores (`NO_EXISTE`, `TEXTO_LARGO`, `FOTOS_MAXIMO`, `MENSAJE_VACIO`, `FOTO_VENCIDA`, `ESPERA`) | Task 2, Step 7; pruebas de texto, fotos inválidas y `CHAT_ESPERA` |
| 6.2: rondas, «sin contestar», lo leído con tope en el último id, reabrir al escribir la clienta | Task 2 (prueba de rondas); Task 4 (marcar, resolver y reabrir) |
| 9: un aviso por ronda, a los 15 minutos, caduca a los 7 días, clave `chat:<lado>:<id>`, pedido de la invitada o el marcado, nace descartado con la tienda apagada | Task 2, Step 7; pruebas de rondas, de `pedido_id` y de `'inactivo'` |
| 7.1 / 5.3 n.º 8 a 13: las seis de la clienta, solo del service role, con `_solo_servidor` y la tienda apagada en `CHAT_NO_DISPONIBLE` | Task 3, Step 4 (§4); `chat.test.ts` (P1·T3, 9 pruebas) y `rls/chat.test.ts` (P1·T3) |
| 5.3 n.º 8: páginas de 50, `hay_anteriores`, gana `p_desde_id`; `firma` sin el personal; `clienta_escribio` | Task 3; pruebas de paginación y de «la clienta con cuenta escribe» |
| 5.3 n.º 9: pedido marcado de la cuenta (sin borrar) o el de la invitada; con fotos y sin conversación, `CHAT_FOTO_VENCIDA` | Task 3; pruebas de cuenta, invitada y fotos |
| 5.3 n.º 10 y 8 (topes): tipo y tamaño, tope de 50 vivas contando las de la tienda | Task 3; `chat-limites.test.ts` (tope) y prueba de fotos |
| 10: cuota diaria de las clientas, 150 MB desde las 00:00 del Centro y 200 fotos al día en toda la tienda web; una confirmada cuenta su tamaño real | Task 3; `chat-limites.test.ts` (MB, día anterior, tamaño real y 200 fotos) |
| 8: 3 fotos por mensaje | Task 3; `chat-limites.test.ts` (3 fotos por mensaje) |
| 8: 20 mensajes cada 10 minutos por conversación, solo la clienta; el contador queda guardado | Task 2 (preajuste) y Task 3 (`chat-limites.test.ts`, el mensaje 21) |
| 5.3 n.º 11: `registrar_foto_clienta` contra `storage.objects` (tipo y tamaño reales) | Task 3; prueba de `registrar_foto_clienta` (sin archivo, otro tipo, otra conversación, 24 h) |
| 5.3 n.º 12 y 13: `marcar_leida_clienta` y `foto_clienta` | Task 3; sus dos pruebas |
| 7.2 / 5.3 n.º 14 a 22: las nueve del personal, `es_personal`, `ROL_INSUFICIENTE`, la persona de `usuarios_admin` | Task 4, Step 4 (§5); `chat.test.ts` (P1·T4, 8 pruebas) y `rls/chat.test.ts` (P1·T4) |
| 7.2: con la tienda apagada, las cuatro que escriben dan `CHAT_NO_DISPONIBLE` y las demás funcionan | Task 4; prueba «con la tienda apagada» (por la API) |
| 5.3 (bandeja): filtros, orden por filtro, 25 por página, búsqueda por nombre, correo y número, `nombre`, `pedido_numero`, `extracto`, `fotos` | Task 4; prueba de la bandeja |
| 5.4 (conversación): la clienta, los 10 pedidos, `personal_nombre`, `resuelta_por_nombre`, páginas; no marca leído | Task 4; prueba de `conversacion_panel` (el tope de 10 pedidos solo por lectura del SQL: ver Notas) |
| 5.5: `mensajes_de_pedido_panel` (cuenta: los marcados; invitada: todos; de 1 a 20) | Task 4; su prueba |
| 7.2: autorizar y registrar del panel sin cuota diaria, con tope de 50 | Task 4; prueba de fotos del panel |
| 7.6: los 13 códigos de la 0053, con su texto, en la tarea que los lanza por primera vez | Task 1 (1), Task 2 (7), Task 3 (5); `errores-codigos.test.ts` y `errores-codigos-sql.test.ts` |
| 5.2 y G5: permisos explícitos, `security definer`, `search_path = ''` y volatilidad de cada una | Tasks 2 a 4; `rls/chat.test.ts` (tablas de atributos) y `funciones-servidor.test.ts` |
| 5.8 y G7: tipos a mano en sus anclas, comparados con `gen types` | Task 1, Step 7; Task 2, Step 8; Task 3, Step 5; Task 4, Step 5 |
| 5.12: ayudantes de prueba (`bytesFoto`, `sembrar*`, `fijarMarcas`, `conversacion`, `mensajesDe`, `borrarFotosChatDePrueba`, `avisosChat`, `accesoChat`, `subirFotoClienta`, `subirFotoPanel`) | Task 1, Step 2; Task 2, Step 5; Task 3, Step 1; Task 4, Step 1 |
| G15: cierre con la 0053 dos veces, `db reset`, siembra, setup de Playwright y regresión | Task 5 |

## Notas para quien ejecuta

1. **La base local estaba apagada cuando se escribió este plan** (el `psql` a 54332 no respondió y no se encendió, por la regla de no tocar la pila). Las funciones de antes que usa la 0053 se leyeron de los archivos: `_acceso_pedido` (`0036_pedido_confiable.sql:1067`, regresa `table (pedido_id, acceso_id, por_sesion)`), `_encolar_aviso` (`0036:1121`, siete argumentos), `consumir_rate_limit` (`0029_rate_limit_autopurga.sql:12`), `es_personal` (`0036:95`), `_config` (`0036:109`) y `_solo_servidor`. Antes del Step 7 de la Task 2, por G1, se confirma cada una con `grep -n "function public.<nombre>(" saskesita/supabase/migrations/00*.sql | tail -1` y con `select pg_get_functiondef('public.<nombre>'::regproc)` en la base local. Si alguna cambió de firma, se para y se avisa: no se adapta el plan por su cuenta.
2. **La tienda local está apagada (G6).** Las seis de la clienta y las cuatro del panel que escriben responden `CHAT_NO_DISPONIBLE`. Por eso las pruebas que necesitan la tienda encendida corren dentro de `enTransaccion` con `encenderEn(c)`, y llaman a las funciones con `rpcEn(c, quien, …)` en esa misma conexión. Por la API solo se prueba lo que no depende del encendido: permisos, `ROL_INSUFICIENTE`, las lecturas del panel y `CHAT_NO_DISPONIBLE`.
3. **Ayudantes de más, fuera de 5.12** (todos en `tests/helpers/chat.ts`): `subirAlDeposito` (T1), `encenderEn`, `rpcEn` y el tipo `QuienLlama` (T2), y `llamarChat` (T3, sin exportar). `subirFotoClienta` y `subirFotoPanel` tienen un segundo argumento opcional, `c?: Client`; sin él se comportan como dice 5.12. Lo que consumen las partes 3 y 4 (las firmas de 5.12) no cambia.
4. **G25** (`.rpc("nombre", …)` literal) es para `src/`: `rpc-revocadas.test.ts` solo revisa `src/`. `llamarChat` vive en `tests/helpers/` y por eso puede recibir el nombre en una variable.
5. **Las fotos de verdad se suben fuera de la transacción.** La fila de `mensajes_fotos` vive en la transacción que se deshace; el archivo, en el depósito, queda confirmado. Cada `describe` que sube llama `borrarFotosChatDePrueba()` en su `afterAll`. Si una corrida se corta antes del `afterAll`, esos archivos quedan sin fila en `mensajes_fotos`; `limpiarPorMarca` no los ve, y el `db reset` de la Task 5 los quita de `storage.objects`.
6. **Las cuotas dependen de lo que ya hay hoy en la base compartida.** Las pruebas de `chat-limites.test.ts` miden lo de hoy dentro de su transacción y exigen que no pase de 145 MB, o de 140 MB en la de las 200 fotos (`sumaDeHoy`); si falla esa condición es que quedaron fotos de clientas de otra corrida, no un error de la 0053. El contador `chat_fotos:global` se borra o se fija dentro de la transacción (se deshace con ella).
7. **Orden de `registrar_foto_clienta`.** La regla común 3 de 5.3 dice «revisa sus argumentos» antes del acceso, pero el n.º 11 dice «En este orden: 1. Acceso… 2. `p_sha256`…». El plan sigue al n.º 11, que es el más específico. La prueba de la Task 3 lo fija: sin conversación da `CHAT_FOTO_VENCIDA` aunque la huella esté bien.
8. **`_chat_crear_conversacion` recibe exactamente uno.** Si llegan los dos o ninguno, lanza `CHAT_NO_EXISTE`. El contrato no lo dice (solo «recibe uno de los dos»); como es interna, nadie la llama así, y la prueba de la Task 2 lo fija.
9. **`nombre` con `nullif(btrim(...), '')` también en la cuenta.** 5.3 lo pide así en la bandeja; en `conversacion_panel` dice «`clientes.nombre`». El plan usa la misma regla en las dos para que un nombre de puros espacios salga nulo en los dos lugares (el tipo ya es `text|null`).
10. **El tope de 10 pedidos de `conversacion_panel`** no tiene prueba: haría falta confirmar 11 pedidos de una misma cuenta. Está en el SQL (`limit 10`) y la prueba revisa que sean 10 o menos y del más nuevo al más viejo.
11. **`enviar_mensaje_clienta` crea la conversación antes de revisar el texto** (5.3 n.º 9). Un primer mensaje vacío deja una conversación sin mensajes; la bandeja no la muestra (`ultimo_mensaje_en is not null`).
12. **La bandeja en la base compartida.** Sin búsqueda, `total` cuenta todas las conversaciones de la base, también las de otras pruebas. La prueba de la Task 4 pone una marca única en los nombres y el correo dentro de su transacción y busca por ella.
13. **Los tipos.** Las formas de `src/types/supabase.ts` se escribieron con las reglas de `gen types` (una línea si cabe en 80 columnas). Cada tarea compara con `npx supabase gen types typescript --local` en el scratchpad; si una forma no coincide, se copia la de `gen types`, sin tocar nada más del archivo.
14. **Cuentas de pruebas al final de la parte:** `chat.test.ts` 35 (6 + 9 + 12 + 8), `chat-limites.test.ts` 5, `chat-texto-gemela.test.ts` 3, `chat-reglas.test.ts` 9 y `rls/chat.test.ts` 12 (7 + 2 + 3).
15. Las anclas de los Modify son de texto (G26); los números de línea de este plan (`supabase.ts:2490`, `codigos.ts:245`, `limpieza.ts:81` y `:138`) son de la rama al escribirlo y solo ayudan a encontrarlas.
16. **`encenderEn` bloquea la fila `pedido_confiable` de `configuracion` hasta el `rollback`.** Dos archivos que la encienden a la vez se esperan uno al otro (no se traban: es una sola fila). Por eso las pruebas de esta parte llevan límites de 60 a 120 segundos; si una corrida de `npm run test:db` se alarga, se corre el archivo solo con `npx vitest run --project integracion <ruta>`.
