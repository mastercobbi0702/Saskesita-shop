# 🧪 Matriz de pruebas automatizadas — Saskesita

Suite de pruebas **end-to-end con Playwright** que verifica que cada botón,
enlace, imagen, formulario y elemento de la tienda **funcione como debe**.

- **Total: 92 pruebas · 100% en verde** ✅ (corrida completa, determinista, ~34s).
- Tecnología: `@playwright/test` (navegador Chromium real contra la app en
  `http://localhost:3000`).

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

| Área | Archivo(s) de prueba | Casos | Estado |
|------|----------------------|:-----:|:------:|
| **Tienda pública** (inicio, catálogo, ficha, login/registro, header/footer) | `inicio` · `catalogo` · `producto` · `auth-paginas` · `navegacion` `.publico.spec.ts` | 40 | ✅ |
| **Carrito y checkout** (agregar, cantidades, quitar, envío, pago, validación) | `carrito` · `checkout` `.publico.spec.ts` | 20 | ✅ |
| **Mi cuenta del cliente** (pedidos, preventas/saldo, puntos, datos) | `cuenta.cliente.spec.ts` | 18 | ✅ |
| **Guardias de acceso** (rutas protegidas → login) | `guardias.publico.spec.ts` | 14 | ✅ |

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
- [Guardias de acceso](./matriz/guardias.md)

## Hallazgos (no son bugs funcionales)
- En login/registro, enviar vacío dispara la **validación nativa de HTML5**
  (`required`/`minLength`), que bloquea el envío (la app funciona bien; la prueba verifica ese estado).
- El ícono **👤** del header no expone un nombre accesible propio (tiene `title`
  pero no `aria-label`). Navega bien; **recomendación de accesibilidad:** añadir
  `aria-label="Mi cuenta"`.

## Pendiente de cubrir (siguiente iteración, requieren sesión de admin)
- **Panel de administración** (dashboard, productos, pedidos, inventario, etc.):
  hoy se cubre el **guardia** (redirige a login sin sesión). Las pruebas de la UI
  del panel con sesión de admin se pueden añadir creando una cuenta de admin de
  prueba temporal (se evitó dejar una admin permanente con contraseña conocida
  por seguridad, ya que el sitio está público). La UI del panel **sí** se validó
  manualmente (E2E) durante su construcción.
