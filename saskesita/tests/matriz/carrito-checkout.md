# Matriz de pruebas E2E — Carrito y Checkout (público, sin sesión)

Pruebas en `tests/carrito.publico.spec.ts` y `tests/checkout.publico.spec.ts`
(proyecto Playwright `publico`, `baseURL=http://localhost:3000`).

El carrito vive en `localStorage` (clave `saskesita_carrito_v1`). Cada prueba
parte de un carrito limpio: un `beforeEach` hace `localStorage.clear()` vía
`addInitScript` antes de cada navegación, garantizando aislamiento.

Datos reales del seed usados:

- `figura-nendoroid-sakura` — contado, $850.00, variante única (no pide opción).
- `figura-premium-edicion-limitada` — preventa 50%, $4,500.00, variante única.
- Umbral de envío gratis: $5,000.00. Tarifas: Estafeta $250 / FedEx $300 / Correos $100.
- CP de Acapulco para contra entrega: `39300` (regex `^39[3-9]\d{2}$`).

## Carrito (`/carrito`)

| Página            | Elemento                         | Caso                                               | Resultado esperado                                                        |
| ----------------- | -------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------- |
| /carrito          | Estado vacío                     | Entrar sin nada en el carrito                      | Se ve "Tu carrito está vacío" y el botón "Ver catálogo"                   |
| /carrito          | Botón "Ver catálogo"             | El botón del estado vacío                          | Enlaza a `/catalogo`                                                      |
| /producto/[slug]  | Botón "Agregar al carrito"       | Agregar la figura Sakura desde su ficha            | Aparece el aviso "¡Agregado al carrito!"                                  |
| Header (🛒)       | Globo de conteo                  | Tras agregar 1 unidad                              | El globo del header muestra "1"                                           |
| /catalogo → ficha | Navegación real                  | Entrar al primer producto del catálogo y agregarlo | Se confirma "¡Agregado al carrito!" y el globo muestra conteo             |
| /carrito          | Renglón de producto              | Con la figura en el carrito                        | Aparece el nombre "Figura Nendoroid Sakura" y su precio "$850.00"         |
| /carrito          | Control de cantidad (+)          | Pulsar "Agregar una unidad"                        | El número sube a 2 y el subtotal pasa a "$1,700.00"; el globo muestra "2" |
| /carrito          | Control de cantidad (−)          | Pulsar "Quitar una unidad"                         | El número baja a 1 y el subtotal vuelve a "$850.00"                       |
| /carrito          | Botón "Quitar"                   | Eliminar el renglón                                | El renglón desaparece y se muestra el estado vacío                        |
| /carrito          | Enlace "Ir a pagar"              | Atributo href                                      | Enlaza a `/checkout`                                                      |
| /carrito          | Enlace "Seguir comprando"        | Atributo href                                      | Enlaza a `/catalogo`                                                      |
| /carrito          | Persistencia (localStorage)      | Recargar la página con producto en el carrito      | El renglón y el conteo sobreviven a la recarga                            |
| /carrito          | Bloque anticipo/saldo (preventa) | Agregar la figura premium en preventa              | El resumen muestra el bloque de "anticipo" y "Saldo a liquidar después"   |

## Checkout (`/checkout`)

| Página    | Elemento                         | Caso                                             | Resultado esperado                                                                                       |
| --------- | -------------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| /checkout | Estado vacío                     | Entrar con el carrito vacío                      | Se ve "Tu carrito está vacío" y "Ver catálogo"                                                           |
| /checkout | Bloques de pasos                 | Con producto en el carrito                       | Se ven "Tus datos", "Envío" y "Método de pago"                                                           |
| /checkout | Selector de paquetería           | Con producto (subtotal < $5,000)                 | Se ven Estafeta/FedEx/Correos con su tarifa ($250/$300/$100)                                             |
| /checkout | Métodos de pago                  | Lista de métodos                                 | Se ven los 3: Mercado Pago, transferencia manual y contra entrega (SPEI oculto hasta tener conciliación) |
| /checkout | Resumen                          | Con producto                                     | Se ven "Subtotal", "Envío" y "A pagar hoy"                                                               |
| /checkout | Envío gratis                     | Subir cantidad hasta subtotal ≥ $5,000           | Las paqueterías muestran "Gratis" y aparece el aviso de envío gratis                                     |
| /checkout | Contra entrega (sin CP Acapulco) | CP vacío o no-Acapulco                           | El método "Pago contra entrega" está deshabilitado                                                       |
| /checkout | Contra entrega (CP Acapulco)     | Escribir CP `39300`                              | El método "Pago contra entrega" se habilita                                                              |
| /checkout | Validación nombre                | Confirmar con todo vacío                         | Error "Escribe tu nombre."                                                                               |
| /checkout | Validación correo                | Confirmar con nombre pero correo inválido        | Error "Escribe un correo válido."                                                                        |
| /checkout | Validación dirección             | Confirmar con nombre y correo pero sin dirección | Error "Completa tu dirección de envío."                                                                  |

> Nota: NO se confirma ningún pedido válido. Las pruebas se detienen en la
> validación del formulario; no se crean registros en la base de datos.
