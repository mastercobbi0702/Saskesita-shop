# Suite de pruebas · Saskesita

Pirámide de pruebas en cuatro niveles, organizada por **proyectos de Vitest**
(`vitest.config.ts`) más las pruebas **E2E** de Playwright.

| Proyecto                    | Carpeta                  |  Necesita BD  | Qué cubre                                                                                                                                                                                                                                                                               |
| --------------------------- | ------------------------ | :-----------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unit`                      | `tests/unit/`            |      No       | Lógica pura (formato de precios, transición de estados de envío, redirección segura).                                                                                                                                                                                                   |
| `contract`                  | `tests/contract/`        |  No (mocks)   | Contrato del **webhook de Mercado Pago**: firma HMAC, fail-closed sin secreto, moneda, monto re-leído, idempotencia y reintento 500 (PAY-02).                                                                                                                                           |
| `integracion`               | `tests/integracion/`     |    **Sí**     | **Flujo de dinero** real: `crear_pedido` (totales, envío, umbral gratis, zona contra-entrega, reserva, SIN_STOCK, puntos), `validar_pago` (idempotencia, materialización, anti-sobreventa, admin-only), `confirmar_pago_externo` (fix **PAY-01**), `cancelar_pedido`, `canjear_puntos`. La postventa de B4 (devoluciones con descuento, rechazos, bonificación aparte, cancelar desde el panel) también con la tienda encendida, en una transacción que se deshace: los avisos nacen vivos y su render trae lo que el correo necesita (`avisos-postventa-encendido`). |
| `rls`                       | `tests/rls/`             |    **Sí**     | **Aislamiento multi-tenant**: cliente A no lee/escribe datos de B (pedidos, pagos, saldos, puntos, direcciones, perfil), el anónimo no ve pedidos, y el rol cliente no ejecuta operaciones de admin (`validar_pago`, `cancelar_pedido`, `marcar_preventa_lista`, `ajustar_inventario`). |
| E2E `publico/cliente/admin` | `tests/*.spec.ts`        | Sí (app + BD) | Navegación y estructura, no mutante (`npm run test:e2e`, Playwright).                                                                                                                                                                                                                   |
| E2E `dinero`                | `tests/*.dinero.spec.ts` | Sí (app + BD) | **Flujo de dinero de punta a punta**: COMPLETA una compra real (carrito → checkout → confirmación) y verifica el pedido y sus totales en la BD (`npm run test:e2e:dinero`).                                                                                                             |

## Comandos

```bash
npm test               # todo (las suites de BD se SALTAN si no hay BD)
npm run test:ci        # solo unit + contract (lo que corre el CI rápido)
npm run test:db        # solo integración + RLS (requiere Supabase local)
npm run test:unit
npm run test:contract
npm run test:integracion
npm run test:rls
npm run test:watch     # modo interactivo
```

## Requisitos para las suites de BD (`integracion`, `rls`)

Se ejecutan contra una **Supabase local** (Docker), nunca contra producción.

1. Docker corriendo.
2. `supabase start` (en `saskesita/`) — levanta el stack y aplica las migraciones `0001`–`0018` + seed.
   Con la base ya creada, cada `supabase start` quita `pg_net` (CLI v3) y las pruebas de avisos fallan con «schema "net" does not exist». Se repone con `npx supabase db reset` (corre `supabase/roles.sql`) o con `create extension if not exists pg_net schema extensions;` en la base local.
3. `.env.local` con las claves locales (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`). Alternativamente, variables `SUPABASE_TEST_URL` / `SUPABASE_TEST_ANON_KEY` / `SUPABASE_TEST_SERVICE_ROLE_KEY`.

Si no hay credenciales, esas suites se **saltan** de forma elegante (el CI rápido sin Docker sigue en verde). Con `EXIGIR_SESION=1` **fallan** en lugar de saltarse, igual que las E2E sin cuentas QA o sin `tests/.auth/admin.json` (`tests/helpers/sesion.ts`). El workflow nocturno `.github/workflows/pruebas-bd.yml` levanta Supabase en el runner, siembra las cuentas QA con contraseñas al azar y corre, con `EXIGIR_SESION=1`, integración, RLS, el proyecto setup y todos los proyectos de Playwright con la tienda apagada y encendida, sin reintentos y con pg_cron sin lanzar sus procesos a media corrida (B7 T1). Las suites de Vitest no exigen la sesión de admin: `npm run test:db` corre antes del proyecto setup.

## Cómo está aislado el estado

- Cada corrida usa una **`MARCA`** única (ver `helpers/entorno.ts`). Productos, usuarios y pedidos de prueba la llevan en su nombre/slug/email.
- La limpieza (`helpers/limpieza.ts`) borra **solo** lo de la `MARCA`, usando una conexión directa de Postgres con `session_replication_role = 'replica'` para poder borrar incluso los registros legales que la migración `0017` protege con triggers de inmutabilidad.
- Los usuarios se crean con la **Admin API** de Auth (email confirmado); el trigger `trg_crear_cliente` genera su fila en `clientes`.
- **La configuración global se comparte entre los workers** (B7 T5). Cada prueba E2E toma un candado consultivo de Postgres sobre ella (`tests/fixtures.ts`, `helpers/candado.ts`). Por omisión lo toma **compartido**, y la prueba que cambia la tarifa de Estafeta, el umbral de envío gratis, los datos bancarios, las categorías del menú o el interruptor «Mostrar agotados» (B7 T7) lo toma **exclusivo** con `test.use({ configGlobal: "exclusivo" })`. Esa prueba espera a que terminen las demás que están corriendo, y las nuevas esperan a que ella devuelva lo que había. `asegurarConfig()`, que se llama desde un `beforeAll`, envuelve su escritura en `conCandadoConfig()`, que usa la misma conexión del worker. Fuera de una prueba no se le acaba el tiempo al gancho: un `beforeAll` tiene 30 s y, con una prueba exclusiva en la cola, su candado compartido espera a la prueba más larga en curso de los otros workers (hasta 200 s) y luego a la exclusiva. Por eso `conCandadoConfig()` primero lo pide sin esperar y, si no se lo dan, le suma 10 minutos al gancho con `test.info()` antes de esperar (`tests/integracion/candado-config.test.ts`). Una spec con varias pruebas que cambia la configuración la pone y la devuelve en cada prueba (`beforeEach`/`afterEach`, que el candado exclusivo cubre), no en `beforeAll`/`afterAll`: con `fullyParallel` cada worker corre su propio `beforeAll` y `afterAll`, y el segundo respaldaría lo que puso el primero (`mi-pedido-vida`).

## Helpers (`tests/helpers/`)

- `entorno.ts` — carga de `.env.local`/`.env.test.local`, detección de credenciales y `MARCA`.
- `clientes.ts` — `admin()` (service_role), `anonimo()` (anon), `crearUsuario()` / `crearAdmin()` con sesión iniciada.
- `siembra.ts` — `crearVariante()`, `asegurarConfig()`, `payloadPedido()`, `inventarioDe()`, `pagoDePedido()`, `limpiarTodo()`.
- `limpieza.ts` — borrado por `MARCA` robusto frente a triggers/inmutabilidad (los cupones, sin importar mayúsculas, porque el panel los guarda en MAYÚSCULAS).
- `candado.ts` — `tomarCandado()` para dos specs que cambian la misma fila global (el destacado del héroe, B7 T1), y `tomarCandadoConfig()` / `conCandadoConfig()` para el candado de la configuración global de las E2E.
- `setup-ws.ts` — polyfill de `WebSocket` (`ws`) para `@supabase/supabase-js` en Node < 22.
- `crear-pedido.ts` — `crearPedidoComoTienda()`: llama `crear_pedido` como la tienda web (service role con `auth_uid`), porque con la tienda encendida anon y authenticated ya no la ejecutan (B7 T2).
- `checkout.ts` — `marcarCasillasLegales(page)`: con la tienda encendida marca las casillas de términos, privacidad y pena de preventa antes de «Confirmar»; con la tienda apagada comprueba que no aparecen.
- `suite-encendida.ts` — `encenderSuite()` / `apagarSuite()` del globalSetup y globalTeardown de la pasada con `TIENDA_ENCENDIDA=1`, y el respaldo y la restauración que comparte con el ensayo de 3k.

## Añadir pruebas

- **Unitaria** de una función pura → `tests/unit/<modulo>.test.ts`.
- **De una RPC de dinero** → `tests/integracion/`, sembrando con `crearVariante`/`crearUsuario` y aseverando contra `inventarioDe`/`pagoDePedido`.
- **De una política RLS nueva** → `tests/rls/`, con dos usuarios (`A`, `B`) verificando que A no alcanza lo de B.
- **E2E que compra** → llama `marcarCasillasLegales(page)` antes de «Confirmar», y siembra pedidos con `crearPedidoComoTienda(payloadPedido(…))` (el payload ya trae las aceptaciones): toda la suite corre también con la tienda encendida (`TIENDA_ENCENDIDA=1`). Si una prueba solo tiene sentido con la tienda apagada, `test.skip(TIENDA_ENCENDIDA, "<motivo>")` y su equivalente encendido en la misma pasada.

> Nota: la migración `0017` (constraints, FORCE RLS, inmutabilidad, auditoría) fue validada localmente corriendo TODA la suite con `0017` aplicada: las 55 pruebas pasan. `FORCE RLS` no rompe las funciones `SECURITY DEFINER` porque sus dueños (`postgres`, `service_role`) tienen `BYPASSRLS`, igual que en producción.

## Pruebas que corren solas (fase 3)

Tocan permisos, políticas o datos globales de la base local; por eso se saltan en `npm run test:db` y se corren aparte, sin otras suites al mismo tiempo:

| Comando | Qué prueba |
| --- | --- |
| `PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/encendido-0036.test.ts tests/integracion/cierre-0037.test.ts tests/integracion/invariantes-pedido-confiable.test.ts` | Encendido, apagado, anuncio de enlaces, la 0037 y su reversa, y el caso I2 de las invariantes (dentro de transacciones que se deshacen) |
| `PRUEBA_ENCENDIDO=1 npx playwright test --project encendido --workers 1`, poniendo en ese mismo comando `CRON_SECRET` con cualquier valor desechable y `RESEND_API_KEY` vacía | La tienda web con la fase 3 encendida (3h). Playwright hereda `CRON_SECRET` al servidor que levanta; sin ella los 52 e2e (19 archivos; cuéntalos con `--list`) se saltan en lugar de correr. Con `RESEND_API_KEY` vacía no se envían correos reales: los avisos de las specs que quitan la pausa de la bandeja salen al Mailpit de la pila (54334), donde se leen sus asuntos, cifras y códigos |
| `PRUEBA_ENCENDIDO=1 npx playwright test --project encendido --workers 1 tests/simulacion-tienda.encendido.spec.ts`, con las mismas `CRON_SECRET` y `RESEND_API_KEY` | Simulación de punta a punta (B7 T3), lenta y sola: clienta y dueña en dos navegadores a la vez. Transferencia de contado hasta la devolución y el reembolso transferido (la base cuadra: invariantes, bolsa, reservas e inventario, y los avisos en orden); invitada a la que la tienda cancela con saldo a favor, crea su cuenta (M10) y lo pasa con su enlace y su código; canje de puntos usado en el checkout; doble clic en «Confirmar pedido», rápido y con la red lenta; cupón de un solo uso que vuelve cuando vence el pedido. Los códigos y enlaces se leen del Mailpit |
| `PRUEBA_ENCENDIDO=1 npx playwright test --project=encendido-movil --workers 1`, con las mismas `CRON_SECRET` y `RESEND_API_KEY` | Subir el comprobante desde Safari de iPhone (WebKit) con la tienda encendida (B3 T14): HEIC y PDF de más de 5 MB rechazados, la foto grande reducida a 2000 px y «Reemplazar el que subí». Necesita `npx playwright install webkit` |
| `PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0045.test.ts tests/integracion/runbook-0045.test.ts tests/integracion/reversa-0046.test.ts tests/integracion/runbook-0046.test.ts tests/integracion/reversa-0047.test.ts tests/integracion/runbook-0047.test.ts tests/integracion/reversa-0048.test.ts tests/integracion/runbook-0048.test.ts tests/integracion/reversa-0049.test.ts tests/integracion/runbook-0049.test.ts tests/integracion/guarda-0049.test.ts tests/integracion/reversa-0050.test.ts tests/integracion/runbook-0050.test.ts` | Las reversas de la cadena «antes de encender», la verificación del runbook §0045 y la de los runbooks §0046 a §0050 tras la reversa (dentro de transacciones que se deshacen), y la 0049 completa aplicada dos veces seguidas (`guarda-0049`, B5-bis T17). La copia literal de las reversas 0048, 0049 y 0050 (R1) solo lee archivos y corre siempre, también sin `PRUEBA_ENCENDIDO`. Van de la última hacia atrás: con la 0050 en la pila, las de la 0049 y anteriores la quitan antes con `reversa-0050.sql` (`sin0050`, B6 T9); con la 0049 en la pila, las de la 0048 y anteriores la quitan antes con `reversa-0049.sql` (`sin0049`), después de cancelar en su transacción lo devuelto «sin pena» que la detendría (`sinDatosDe0049`); con la 0048 en la pila, las pruebas de las reversas de la 0047 y la 0046 corren antes `reversa-0048.sql` (y la 0046, también `reversa-0047.sql`), después de dejar resueltos en su transacción los datos que detendrían la de la 0048 (`tests/helpers/reversas.ts`). Toman candados fuertes sobre pedidos, pagos, comprobantes, compensaciones, devoluciones, productos, saldos, el boletín, políticas, storage y la configuración |
| `PRUEBA_ENSAYO=activar …` / `PRUEBA_ENSAYO=desactivar …` sobre `tests/integracion/ensayo-encendido.test.ts` | Ensayo con commit; ver el plan de 3k, Tarea 10 |
| `PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/encendido-ayudantes.test.ts` | Los ayudantes de encendido (B7 T2): `encenderTienda()`/`apagarTienda()` devuelven lo que había (también anidados y con la tienda ya encendida), y `encenderSuite()`/`apagarSuite()` corren el activar real y lo deshacen, se niegan con otra corrida viva y recuperan una que se cortó. Hace commit y lo deshace al terminar |
| `TIENDA_ENCENDIDA=1 PRUEBA_ENCENDIDO=1 npx playwright test --workers 1 --retries=0`, con `CRON_SECRET` desechable y `RESEND_API_KEY` vacía en el mismo comando | Toda la suite con la tienda encendida y los permisos reales (B7 T2): el globalSetup (`tests/global-encendida.ts`) respalda la configuración, prepara las compuertas, corre `supabase/snippets/0036_activar.sql` e invalida el caché de la tienda web; el globalTeardown (`tests/global-encendida-fin.ts`) corre `supabase/reversa/0036_desactivar.sql` y devuelve lo respaldado. Si una corrida se corta, `node_modules/.cache/suite-encendida.json` queda: la siguiente apaga la base, borra el archivo y se detiene (vuelve a lanzarla). Con otra corrida viva se niega a empezar |
| `PRUEBA_CARGA=1 npx vitest run tests/integracion/carga-negocio.test.ts` | 1000 flujos con las invariantes I1–I9 |
| `PRUEBA_SIMULACION=1 SEMILLA=<n> npx vitest run --project integracion tests/integracion/simulacion-mes.test.ts` | Un mes simulado en la base (B7 T4), sola y con la tienda encendida solo en la configuración (`encenderTienda`, sin el activar real): 30 clientas, 40 productos de contado y preventa y 30 días de acciones al azar con la semilla (`SEMILLA`, 1 si falta): pedidos, comprobantes, envíos, cancelaciones, devoluciones, compensaciones, llegadas y plazos de preventa. Cada día corre los procesos programados y revisa las invariantes, las reservas, el inventario, los saldos, los puntos, los cupones, la bolsa y el dinero de cada pedido; si algo no cuadra, el error dice la semilla y el día. Las semillas 1, 2 y 3 tardan menos de un minuto cada una |
