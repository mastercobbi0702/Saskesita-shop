# Matriz de pruebas — Mi cuenta (sesión de cliente)

Specs: `tests/cuenta.cliente.spec.ts` · Proyecto Playwright: `cliente`
(reutiliza la sesión de `qa.cliente@saskesita.test`, preparada por `auth.setup.ts`).

La cuenta de QA es **nueva, sin pedidos, preventas ni puntos**: las pruebas
validan estructura y **estados vacíos**. No mutan datos (no canjean puntos, no
guardan datos personales ni cierran sesión).

| Página | Elemento | Caso | Resultado esperado |
|---|---|---|---|
| Layout `/cuenta` | Sidebar (avatar + saludo) | Cargar `/cuenta` | El `<aside>` muestra el avatar (sticker de la mascota), el saludo "Hola, …" y el correo `qa.cliente@saskesita.test` |
| Layout `/cuenta` | Enlaces de navegación | Cargar `/cuenta` | Los 4 enlaces existen con su href: Mis pedidos→`/cuenta`, Mis preventas y saldo→`/cuenta/preventas`, Mis puntos→`/cuenta/puntos`, Mis datos→`/cuenta/datos` |
| Layout `/cuenta` | Botón "Cerrar sesión" | Cargar `/cuenta` | El botón "Cerrar sesión" es visible (NO se hace clic para no invalidar la sesión compartida) |
| Layout `/cuenta` | Ítem activo (aria-current) | Estar en `/cuenta` | "Mis pedidos" tiene `aria-current="page"`; los demás no |
| Layout `/cuenta` | Navegación entre secciones | Clic en cada enlace del sidebar | Navega a la ruta correcta, muestra el `<h1>` de la sección y marca el enlace como activo (`aria-current="page"`) |
| Mis pedidos `/cuenta` | Encabezado | Cargar `/cuenta` | `<h1>` "Mis pedidos" visible |
| Mis pedidos `/cuenta` | Estado vacío | Cuenta sin pedidos | Muestra "Aún no tienes pedidos" y el botón "Explorar la tienda" con href `/catalogo` |
| Mis preventas y saldo `/cuenta/preventas` | Encabezado | Cargar la página | `<h1>` "Mis preventas y saldo" visible |
| Mis preventas y saldo `/cuenta/preventas` | Saldo a favor | Cuenta sin saldo | Muestra "Saldo a favor disponible" y el monto `$0.00` |
| Mis preventas y saldo `/cuenta/preventas` | Estado vacío de preventas | Cuenta sin preventas | Muestra el bloque "Preventas activas" y el estado vacío "No tienes preventas activas" |
| Mis puntos `/cuenta/puntos` | Encabezado + saldo | Cargar la página | `<h1>` "Mis puntos" visible y el saldo "0 puntos" |
| Mis puntos `/cuenta/puntos` | Sección "cómo funciona" | Cargar la página | Los 3 pasos visibles: "Compra", "Acumula", "Canjea" |
| Mis puntos `/cuenta/puntos` | Botones de canje (50/100/200) | Saldo de puntos = 0 | Los 3 botones están **deshabilitados** (texto "Te faltan 50/100/200"); no existe ningún botón "Canjear" activo. NO se dispara el canje |
| Mis puntos `/cuenta/puntos` | Historial | Cuenta sin movimientos | Muestra "Historial de puntos" y el estado vacío "Todavía no tienes movimientos de puntos" |
| Mis datos `/cuenta/datos` | Encabezado + datos personales | Cargar la página | `<h1>` "Mis datos" y sección "Datos personales" visibles |
| Mis datos `/cuenta/datos` | Campos del formulario | Cargar la página | Campos "Nombre" y "Teléfono (WhatsApp)" visibles; "Correo electrónico" con valor `qa.cliente@saskesita.test` y atributo `readonly` |
| Mis datos `/cuenta/datos` | Botones del formulario | Cargar la página | Botones "Guardar cambios" y "Cancelar" visibles (NO se guarda nada) |
| Mis datos `/cuenta/datos` | Direcciones | Cargar la página | Sección "Mis direcciones" visible |
| Header | Ícono 👤 (Mi cuenta) | Clic en el ícono desde `/catalogo` | El link `header a[href="/cuenta"][title="Mi cuenta"]` navega a `/cuenta` y muestra "Mis pedidos" |
