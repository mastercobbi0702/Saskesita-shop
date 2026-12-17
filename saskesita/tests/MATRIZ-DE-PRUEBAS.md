# 🧪 Matriz de pruebas automatizadas — Saskesita

Suite de pruebas **end-to-end con Playwright** que verifica que cada botón,
enlace, imagen, formulario y elemento de la tienda **funcione como debe**.

- **Total al cerrar el bloque B1 «Acceso y seguridad» (16-12-2026, migración 0045): 2,910 pruebas en verde** ✅
  - Vitest, 2,333: unit 851 · contract 356 · integración 944 · RLS 182. Se saltan 37 de integración, las que corren solas con `PRUEBA_ENCENDIDO`, `PRUEBA_ENSAYO` o `PRUEBA_CARGA` (ver `tests/README.md`).
  - Playwright, 577: setup 2 · publico 244 · dinero 177 · cliente 21 · admin 92 · movil 9 · a11y 18 · encendido 14. La tienda encendida corre aparte, con `PRUEBA_ENCENDIDO=1 … --project encendido --workers 1`.
  - Contra la línea base de la Tarea 0 de B1 (commit `317b94e`): unit 752 → 851 · contract 299 → 356 · integración 929 → 944 (se saltan 36 → 37) · RLS 158 → 182 · Playwright 542 → 577 (publico 236 → 244 · dinero 152 → 177 · a11y 17 → 18 · encendido 13 → 14; setup, cliente, admin y movil igual). Integración y RLS salen de la corrida de la Tarea 0; lo demás se contó en ese commit con `vitest list` y `playwright test --list`. No se quitó ninguna prueba. Dos cambiaron de nombre porque la 0045 cambió lo que revisan: `rls/etiquetas-catalogo` (ahora seis políticas) y `rls/pedido-confiable-escritura-directa` (el almacén ya no ve el pedido). La que se suma a las saltadas es `integracion/reversa-0045`, que corre sola con `PRUEBA_ENCENDIDO=1`.
  - Antes (jul 2026): 428 (280 E2E + 148 Vitest).
- Lo nuevo de B1: permisos por rol del personal (`rls/personal-permisos-0045`), 2FA de punta a punta, roles por dirección, bajas y cierre de sesión (`acceso-personal.dinero`), registro, enlaces con `token_hash`, cambio de contraseña, Mis datos (`cuenta-acceso.dinero`), Mis direcciones (`mis-direcciones.encendido`, `integracion/direcciones-0045`), la verificación del runbook de la 0045 (`integracion/runbook-0045`) y mensajes de acceso (`contract/acciones-auth`, `unit/guardia-sesion`, `unit/destino-auth`).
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

| Área                                                                                         | Archivo(s) de prueba                                                                        | Casos | Estado |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | :---: | :----: |
| **Tienda pública** (inicio, catálogo, ficha, login/registro, header/footer)                  | `inicio` · `catalogo` · `producto` · `auth-paginas` · `navegacion` `.publico.spec.ts`       |  40   |   ✅   |
| **Carrito y checkout** (agregar, cantidades, quitar, envío, pago, validación)                | `carrito` · `checkout` `.publico.spec.ts`                                                   |  20   |   ✅   |
| **Mi cuenta del cliente** (pedidos, preventas/saldo, puntos, datos)                          | `cuenta.cliente.spec.ts`                                                                    |  18   |   ✅   |
| **Panel admin — catálogo** (dashboard, productos, alta, inventario)                          | `admin-dashboard` · `admin-productos` · `admin-inventario` `.admin.spec.ts`                 |  24   |   ✅   |
| **Panel admin — operación** (pedidos, validación, envíos, clientes, reportes, configuración) | `admin-pedidos` · `admin-operacion` `.admin.spec.ts`                                        |  31   |   ✅   |
| **Guardias de acceso** (rutas protegidas → login con el destino exacto)                      | `guardias.publico.spec.ts`                                                                  |  32   |   ✅   |
| **Acceso y seguridad** (B1: 2FA, roles del personal, bajas, registro, contraseña, Mis datos) | `acceso-personal` · `cuenta-acceso` `.dinero.spec.ts` · `mis-direcciones.encendido.spec.ts` |  26   |   ✅   |
| **Setup** (login de cliente y admin de prueba)                                               | `auth.setup.ts`                                                                             |   2   |   ✅   |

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
