# 🧪 Matriz de pruebas automatizadas — Saskesita

Suite de pruebas **end-to-end con Playwright** que verifica que cada botón,
enlace, imagen, formulario y elemento de la tienda **funcione como debe**.

- **Total al cerrar B4-bis «Correcciones de la postventa» (19-12-2026, la 0048 corregida en su sitio): 3,772 pruebas en verde** ✅
  - Vitest, 3,147: unit 1,289 · contract 433 · integración 1,232 · RLS 193. Se saltan 58 de integración, las que corren solas con `PRUEBA_ENCENDIDO`, `PRUEBA_ENSAYO` o `PRUEBA_CARGA` (ver `tests/README.md`). Con `PRUEBA_ENCENDIDO=1` se corrieron aparte y pasan las reversas y los runbooks de la 0045 a la 0048 (50) y `encendido-0036`, `cierre-0037` e `invariantes-pedido-confiable` (44).
  - Playwright, 625: setup 2 · publico 244 · dinero 203 · cliente 21 · admin 94 · movil 9 · a11y 19 · encendido 32 · encendido-movil 1. La tienda encendida corre aparte, con `PRUEBA_ENCENDIDO=1 … --project=encendido --workers 1`, y en Safari de iPhone (WebKit) con `--project=encendido-movil`.
  - Contra el cierre de B4: unit 1,220 → 1,289 · contract 429 → 433 · integración 1,191 → 1,232 (se saltan 56 → 58) · RLS 193 igual · Playwright 619 → 625 (encendido 26 → 32; los demás proyectos igual). Se contó con `vitest run` por proyecto y `playwright test --list` (sin los 2 del setup, que cliente y admin listan como dependencia). No se quitó ninguna prueba. Siete cambiaron de nombre porque B4-bis cambió lo que revisan: el retraso que canceló el pedido entero ya deja cambiar a saldo a favor (`integracion/cambiar-a-saldo`, `unit/lo-que-sigue-acciones`, `unit/reembolsos-presentacion`), la bonificación con una pieza repetida y el mismo reclamo otra vez (`contract/acciones-compensaciones`, `bonificacion.encendido`), la revocación de «Mi pedido» con 12 claves (`integracion/mi-pedido-3e`) y la consulta del runbook que también lista el paquete perdido ya repuesto (`integracion/runbook-0048`). Se suman 2 a las saltadas, que corren solas con `PRUEBA_ENCENDIDO=1`: dos casos de `integracion/reversa-0048` (lo recibido de un pago incompleto en un pedido sin cancelar y el paquete perdido ya repuesto en un pedido en camino).
- **Al cerrar el bloque B4 «Postventa y dinero» (18-12-2026, migración 0048): 3,652 pruebas en verde**
  - Vitest, 3,033: unit 1,220 · contract 429 · integración 1,191 · RLS 193 (se saltaban 56 de integración).
  - Playwright, 619: setup 2 · publico 244 · dinero 203 · cliente 21 · admin 94 · movil 9 · a11y 19 · encendido 26 · encendido-movil 1.
  - Contra el cierre de B3: unit 977 → 1,220 · contract 377 → 429 · integración 1,103 → 1,191 (se saltan 48 → 56) · RLS 187 → 193 · Playwright 606 → 619 (dinero 200 → 203 · admin 92 → 94 · encendido 18 → 26; los demás proyectos igual). Incluye las correcciones de B3 que llegaron después de su cierre (`02d5be9` a `0d16606`). Se contó con `vitest run` por proyecto y `playwright test --list` (sin los 2 del setup, que cliente y admin listan como dependencia). Se quitaron 8 casos de `integracion/bonificacion-y-reclamaciones`: probaban la bonificación dentro de la bolsa, y B4 la sacó de ella (C/H5). Los reemplaza `integracion/bonificacion-aparte` (10). Diez cambiaron de nombre o de caso porque B4 o las correcciones de B3 cambiaron lo que revisan: la nota interna va aparte de la causa al cancelar desde el panel (`contract/acciones-detalle` (2), `integracion/preventa-cancelar-renglones`), el rango de la bonificación (`contract/acciones-compensaciones`), el correo al rechazar una devolución (`integracion/devolucion-recibida`), las funciones de la 0047 que cambian de definición tras su reversa, ahora 7 (`integracion/runbook-0047`), la lectura de la 0048 (`unit/errores-codigos-sql`), «subio» en el plazo vencido (`integracion/sin-intentos-0047`) y los textos de «Monto incompleto» y del tardío sin intentos (`unit/plantillas-pago` (2)). Se suman 8 a las saltadas, que corren solas con `PRUEBA_ENCENDIDO=1`: `integracion/reversa-0048` (7) y el caso de `integracion/runbook-0048` que corre la reversa.
- **Al cerrar el bloque B3 «Pagos por transferencia y comprobantes» (17-12-2026, migración 0047): 3,250 pruebas en verde**
  - Vitest, 2,644: unit 977 · contract 377 · integración 1,103 · RLS 187 (se saltaban 48 de integración).
  - Playwright, 606: setup 2 · publico 244 · dinero 200 · cliente 21 · admin 92 · movil 9 · a11y 19 · encendido 18 · encendido-movil 1.
  - Contra el cierre de B2: unit 929 → 977 · contract 375 → 377 · integración 1,052 → 1,103 (se saltan 43 → 48) · RLS 186 → 187 · Playwright 601 → 606 (dinero 197 → 200 · encendido 17 → 18 · encendido-movil, proyecto nuevo, 0 → 1; los demás proyectos igual). Se contó con `vitest run` por proyecto y `playwright test --list`. No se quitó ninguna prueba. Ocho cambiaron de nombre o de caso porque B3 cambió lo que revisan: «Cerrar sin aviso» ya solo vale en tardíos y «No aparece en mi cuenta» se rechaza con aviso (`comprobantes-acciones.dinero`, `integracion/cancelar-mi-compra`, `integracion/rechazar-envio-extra` (2), `integracion/revision-rechazar`), la fecha de la transferencia es obligatoria en tardíos (`integracion/revision-aprobar`) y «Sin intentos» y el rechazo de un tardío (`unit/revision-comprobantes` (2)). Se suman 5 a las saltadas, que corren solas con `PRUEBA_ENCENDIDO=1`: `integracion/reversa-0047` (4) y el caso de `integracion/runbook-0047` que corre la reversa.
- **Al cerrar el bloque B2 «Checkout, precios y saldo» (17-12-2026, migración 0046): 3,143 pruebas en verde**
  - Vitest, 2,542: unit 929 · contract 375 · integración 1,052 · RLS 186 (se saltaban 43 de integración).
  - Playwright, 601: setup 2 · publico 244 · dinero 197 · cliente 21 · admin 92 · movil 9 · a11y 19 · encendido 17.
  - Contra el cierre de B1: unit 851 → 929 · contract 356 → 375 · integración 944 → 1,052 (se saltan 37 → 43) · RLS 182 → 186 · Playwright 577 → 601 (dinero 177 → 197 · a11y 18 → 19 · encendido 14 → 17; los demás proyectos igual). Se contó con `vitest run` por proyecto y `playwright test --list`. No se quitó ninguna prueba. Tres cambiaron de nombre porque B2 cambió lo que revisan: en `unit/cookie-sesion` y `contract/cuenta-datos-propios`, el saldo que se suma ahora es solo el vigente; en `unit/errores-codigos-sql`, la lista de excepciones (`SIN_MENSAJE`). Se suman 6 a las saltadas, que corren solas con `PRUEBA_ENCENDIDO=1`: `integracion/reversa-0046` (3), el caso de `integracion/runbook-0046` que corre la reversa y 2 de `integracion/encendido-0036` (la compuerta `productos_sin_pais`). Dos se sumaron tras la revisión del cierre, en verde: un caso de `integracion/runbook-0046` (el saldo vencido expira con la tienda apagada) y `/favoritos` en `a11y`.
- **Al cerrar el bloque B1 «Acceso y seguridad» (16-12-2026, migración 0045): 2,910 pruebas en verde**
  - Vitest, 2,333: unit 851 · contract 356 · integración 944 · RLS 182 (se saltaban 37 de integración).
  - Playwright, 577: setup 2 · publico 244 · dinero 177 · cliente 21 · admin 92 · movil 9 · a11y 18 · encendido 14.
  - Contra la línea base de la Tarea 0 de B1 (commit `317b94e`): unit 752 → 851 · contract 299 → 356 · integración 929 → 944 (se saltan 36 → 37) · RLS 158 → 182 · Playwright 542 → 577 (publico 236 → 244 · dinero 152 → 177 · a11y 17 → 18 · encendido 13 → 14; setup, cliente, admin y movil igual). Integración y RLS salen de la corrida de la Tarea 0; lo demás se contó en ese commit con `vitest list` y `playwright test --list`. No se quitó ninguna prueba. Dos cambiaron de nombre porque la 0045 cambió lo que revisan: `rls/etiquetas-catalogo` (ahora seis políticas) y `rls/pedido-confiable-escritura-directa` (el almacén ya no ve el pedido). La que se suma a las saltadas es `integracion/reversa-0045`, que corre sola con `PRUEBA_ENCENDIDO=1`.
  - Antes (jul 2026): 428 (280 E2E + 148 Vitest).
- Lo nuevo de B1: permisos por rol del personal (`rls/personal-permisos-0045`), 2FA de punta a punta, roles por dirección, bajas y cierre de sesión (`acceso-personal.dinero`), registro, enlaces con `token_hash`, cambio de contraseña, Mis datos (`cuenta-acceso.dinero`), Mis direcciones (`mis-direcciones.encendido`, `integracion/direcciones-0045`), la verificación del runbook de la 0045 (`integracion/runbook-0045`) y mensajes de acceso (`contract/acciones-auth`, `unit/guardia-sesion`, `unit/destino-auth`).
- Lo nuevo de B2: el precio que aceptas es el que pagas (`integracion/crear-pedido-0046`, `integracion/checkout-espejo`, `checkout-precios.dinero`), el carrito al día, el tope de 20 piezas y SIN_STOCK en pantalla (`checkout-sin-stock.dinero`, `unit/carrito-refresco`, `unit/carrito-tope-piezas`), WhatsApp con contra entrega y textos de pago (`checkout-legal.encendido`, `unit/validacion-telefono`), el saldo usado que vuelve con su caducidad (`integracion/saldo-caducidad-reposicion`, `rls/saldo-consumos`), el saldo vencido (`integracion/saldo-vencido`, `pedido-cliente.dinero`), el uso del cupón que vuelve una sola vez (`integracion/cupon-devolucion`), las purgas del mantenimiento (`integracion/mantenimiento-purgas`), el país de origen (`integracion/pais-origen-0046`, `editor-publicar.dinero`), favoritos al día (`favoritos-frescos.dinero`), la caché del catálogo (`cache-productos.dinero`, `unit/regla-update-tag`), el héroe de la portada (`portada.dinero`, `unit/portada-heroe`), la reversa y el runbook de la 0046 (`integracion/reversa-0046`, `integracion/runbook-0046`).
- Lo nuevo de B3: el panel adjunta tras 3 rechazos u 8 comprobantes, la marca «Me escribió a tiempo», la espera de 72 h y el aviso de cancelación que dice la verdad (`integracion/sin-intentos-0047`, `comprobantes-esperando.dinero`), «Cerrar sin aviso» solo en tardíos y el rechazo de un tardío con su ventana de 7 días (`integracion/revision-rechazar`, `comprobantes-acciones.dinero`), la premisa que no manda «súbelo» a quien ya no puede subir (`integracion/avisos-recordatorios`), la fecha de la transferencia obligatoria (`integracion/revision-aprobar`, `comprobantes-acciones.dinero`), adjuntar en un pedido cancelado (`detalle-pedido.dinero`), los correos de pago (`unit/plantillas-pago`, `unit/resend-enviar`), «Mi pedido» después de cada rechazo (`unit/lo-que-sigue-pago`), subir el comprobante desde un iPhone (`subida-celular.encendido-movil`), los plazos de 24 y 48 h y el pago tardío con la tienda encendida (`transferencia-plazos.encendido`), la invariante I3 con los comprobantes del panel (`integracion/invariantes-pedido-confiable`), la reversa y el runbook de la 0047 (`integracion/reversa-0047`, `integracion/runbook-0047`).
- Lo nuevo de B4: el ajuste de inventario sin recorte y con bitácora (`integracion/inventario-ajuste`, `contract/acciones-admin`, `unit/panel-movimientos`, `admin-inventario.admin`), las causas cerradas para cancelar desde el panel con la etiqueta fija en el correo (`integracion/cancelar-panel`, `integracion/preventa-cancelar-renglones`), cancelar en camino sin reponer hasta que el paquete vuelve (`integracion/cancelar-en-camino`, `admin-inventario.admin`), la devolución con descuento por daño y sus fotos (`integracion/devolucion-descuento`, `integracion/limpieza-devoluciones`, `devoluciones-dano.encendido`), el correo al rechazar una devolución (`integracion/devolucion-recibida`), cambiar de transferencia a saldo a favor (`integracion/cambiar-a-saldo`, `reembolsos.dinero`), la bonificación aparte, fuera de la bolsa (`integracion/bonificacion-aparte`, `bonificacion.encendido`), devolver lo de existencia de un mixto atrasado (`integracion/devolucion-mixto-atrasado`, `mixto-devolucion.encendido`), lo recibido de un pago incompleto, que se devuelve sin pagarse dos veces (`integracion/recibido-incompleto-0048`, `pago-incompleto.encendido`), el camino real del panel hasta «Entregado» y «Ya lo recibí» (`postventa-entrega.encendido`), los correos de cancelación con el saldo devuelto (`integracion/render-saldo-devuelto`), los avisos de postventa que nacen vivos con la tienda encendida (`integracion/avisos-postventa-encendido`), la reversa y el runbook de la 0048 (`integracion/reversa-0048`, `integracion/runbook-0048`).
- Lo nuevo de B4-bis: lo recibido de un cargo del envío aparte que se cierra sin cobrarse también se devuelve, con candados contra el doble pago (`integracion/recibido-incompleto-0048`), «Registrar el pago y compensar» que ya no cancela lo de existencia ya enviado, cambiar a saldo a favor tras un retraso que canceló todo y la bonificación sobre lo pagado por las piezas (`integracion/bonificacion-aparte`, `integracion/cambiar-a-saldo`, `integracion/devolucion-mixto-atrasado`, `unit/panel-vistas`), los correos y pantallas de postventa que dicen lo que de verdad pasó (`unit/plantillas-avisos`, `unit/eleccion-compensacion`, `unit/lo-que-sigue-acciones`, `unit/reembolsos-presentacion`, `unit/formato`), reponer la pieza de una reclamación (`integracion/reposicion-pieza`, `reclamaciones.encendido`), la cancelación de la clienta, el reembolso de punta a punta y la devolución rechazada con la tienda encendida y los correos leídos en Mailpit (`postventa-correos.encendido`), y la reversa y el runbook de la 0048 al día (`integracion/reversa-0048`, `integracion/runbook-0048`).
- Cobertura ampliada (jul 2026): cupones, boletín, stock bajo, confirmación, preventa/puntos por UI, operación admin que MUTA (aprobar/rechazar pago, estados, CRUD de productos), login social, recuperación, SEO/JSON-LD, legales, salud y quick wins de urgencia/confianza.
- Tecnología: `@playwright/test` (navegador Chromium real contra la app en
  `http://localhost:3000`).
- 🐞 **La suite ya encontró (y se corrigió) un bug real:** `/panel/configuracion`
  respondía **HTTP 500** porque un Server Component llamaba helpers de un módulo
  `"use client"`. Corregido (helpers movidos a `lectura-config.ts`).

## Cómo correrla

```bash
cd saskesita
npm run test:e2e            # corre toda la suite
npm run test:e2e -- --ui   # modo visual interactivo
npm run test:e2e:report    # abre el reporte HTML del último run
```

> El servidor de desarrollo se levanta/reutiliza solo. La cuenta de cliente de
> prueba (`qa.cliente@saskesita.test`) ya existe en Supabase para los specs con sesión.

## Resumen por área

| Área                                                                                                                                              | Archivo(s) de prueba                                                                                                                                                                                                                                 | Casos | Estado |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---: | :----: |
| **Tienda pública** (inicio, catálogo, ficha, login/registro, header/footer)                                                                       | `inicio` · `catalogo` · `producto` · `auth-paginas` · `navegacion` `.publico.spec.ts`                                                                                                                                                                |  40   |   ✅   |
| **Carrito y checkout** (agregar, cantidades, quitar, envío, pago, validación)                                                                     | `carrito` · `checkout` `.publico.spec.ts`                                                                                                                                                                                                            |  20   |   ✅   |
| **Mi cuenta del cliente** (pedidos, preventas/saldo, puntos, datos)                                                                               | `cuenta.cliente.spec.ts`                                                                                                                                                                                                                             |  18   |   ✅   |
| **Panel admin — catálogo** (dashboard, productos, alta, inventario)                                                                               | `admin-dashboard` · `admin-productos` · `admin-inventario` `.admin.spec.ts`                                                                                                                                                                          |  24   |   ✅   |
| **Panel admin — operación** (pedidos, validación, envíos, clientes, reportes, configuración)                                                      | `admin-pedidos` · `admin-operacion` `.admin.spec.ts`                                                                                                                                                                                                 |  31   |   ✅   |
| **Guardias de acceso** (rutas protegidas → login con el destino exacto)                                                                           | `guardias.publico.spec.ts`                                                                                                                                                                                                                           |  32   |   ✅   |
| **Acceso y seguridad** (B1: 2FA, roles del personal, bajas, registro, contraseña, Mis datos)                                                      | `acceso-personal` · `cuenta-acceso` `.dinero.spec.ts` · `mis-direcciones.encendido.spec.ts`                                                                                                                                                          |  26   |   ✅   |
| **Checkout, precios y saldo** (B2: precio que no cambia, carrito al día, tope de 20, SIN_STOCK, WhatsApp, saldo vencido, favoritos, caché, héroe) | `checkout-precios` · `checkout-sin-stock` · `favoritos-frescos` · `cache-productos` `.dinero.spec.ts` · `checkout-legal.encendido.spec.ts`, y un caso nuevo en `pedido-cliente` · `portada` · `editor-publicar` · `puntos-entrega` `.dinero.spec.ts` |  23   |   ✅   |
| **Pagos por transferencia y comprobantes** (B3: rechazo con aviso, «Cerrar sin aviso» solo en tardíos, fecha obligatoria, «Sin intentos» y «Me escribió a tiempo», adjuntar en un cancelado, subir desde un iPhone, plazos de 24 y 48 h y pago tardío) | `comprobantes-acciones` · `comprobantes-esperando` · `detalle-pedido` `.dinero.spec.ts` · `transferencia-plazos.encendido.spec.ts` · `subida-celular.encendido-movil.spec.ts` |   6   |   ✅   |
| **Postventa y dinero** (B4: ajuste de inventario, paquete que vuelve, devolución con descuento por daño, bonificación aparte, cambio a saldo a favor, mixto atrasado, pago incompleto, «Entregado» y «Ya lo recibí»; B4-bis: reponer la pieza, reclamaciones, cancelación, reembolso y devolución rechazada con sus correos) | `reembolsos` `.dinero.spec.ts` · `admin-inventario.admin.spec.ts` · `bonificacion` · `devoluciones-dano` · `mixto-devolucion` · `pago-incompleto` · `postventa-entrega` · `reclamaciones` · `postventa-correos` `.encendido.spec.ts` |  18   |   ✅   |
| **Setup** (login de cliente y admin de prueba)                                                                                                    | `auth.setup.ts`                                                                                                                                                                                                                                      |   2   |   ✅   |

## Qué se verifica en cada elemento

- **Enlaces:** que tengan el `href` correcto **y** que al hacer clic naveguen a donde deben.
- **Imágenes:** que **carguen de verdad** (`complete && naturalWidth > 0`), no solo que existan.
- **Botones:** presencia, estado habilitado/deshabilitado correcto (ej. CTA "Elige una opción" → "Agregar al carrito"; canje de puntos deshabilitado sin saldo; contra entrega deshabilitado sin CP de Acapulco).
- **Formularios:** campos presentes y validación (envío vacío → error; contraseña corta → bloqueo).
- **Flujos:** agregar al carrito → conteo en el header → carrito → checkout; filtros del catálogo; selección de variante.
- **Seguridad:** las rutas de `/panel` y `/cuenta` redirigen a `/login` sin sesión.

## Reglas de la suite

- **No ensucia la base de datos:** ninguna prueba registra cuentas reales ni
  confirma compras; el carrito vive en `localStorage` y el checkout se prueba
  solo hasta la validación.
- Determinista (sin esperas arbitrarias), selectores por rol/texto.

## Detalle por área

Cada área tiene su tabla completa (Página | Elemento | Caso | Resultado esperado):

- [Tienda pública](./matriz/tienda-publica.md)
- [Carrito y checkout](./matriz/carrito-checkout.md)
- [Mi cuenta](./matriz/mi-cuenta.md)
- [Panel admin — catálogo](./matriz/admin-catalogo.md)
- [Panel admin — operación](./matriz/admin-operacion.md)
- [Guardias de acceso](./matriz/guardias.md)

## Credenciales de prueba (no en el repo)

Los specs con sesión usan cuentas de prueba cuyas contraseñas viven en
`saskesita/.env.test.local` (ignorado por git): `QA_CLIENTE_*` y `QA_ADMIN_*`.
Las cuentas (`qa.cliente@saskesita.test`, `qa.admin@saskesita.test`) existen en
Supabase. Sin ese archivo, los proyectos `cliente`/`admin` se omiten.

## Hallazgos (no son bugs funcionales)

- En login/registro, enviar vacío dispara la **validación nativa de HTML5**
  (`required`/`minLength`), que bloquea el envío (la app funciona bien; la prueba verifica ese estado).
- El ícono **👤** del header no expone un nombre accesible propio (tiene `title`
  pero no `aria-label`). Navega bien; **recomendación de accesibilidad:** añadir
  `aria-label="Mi cuenta"`.

## Alcance y notas

- **Panel de administración:** cubierto con sesión de admin (cuenta de prueba
  con contraseña **fuerte fuera del repo**). Pruebas de **solo lectura** (no
  mutan la BD): verifican estructura, navegación, presencia de botones de acción
  y validación de formularios, sin crear/guardar registros.
- **Mutaciones reales** (crear producto, cambiar estado de pedido, aprobar pago,
  guardar configuración) **no se ejecutan** en la suite para no ensuciar la base
  de datos de producción; esos flujos se validaron manualmente durante la
  construcción. Un siguiente paso sería probarlos contra una BD de pruebas
  separada (rama de Supabase) con limpieza automática.
