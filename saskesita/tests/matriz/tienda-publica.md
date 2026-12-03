# Matriz de pruebas — Tienda pública (sin sesión)

Cobertura E2E de la tienda pública de Saskesita. Specs del proyecto `publico`
(`*.publico.spec.ts`). Ninguna prueba crea datos (no registra cuentas, no
completa compras): sólo navegación, presencia, imágenes y validación de UI.

Slugs reales usados en las fichas de producto (datos de QA en Supabase):
`figura-nendoroid-sakura` (simple disponible), `peluche-totoro-mediano`
(variantes talla+color), `figura-premium-edicion-limitada` (preventa).

| Página                            | Elemento                 | Caso                   | Resultado esperado                                                                                                |
| --------------------------------- | ------------------------ | ---------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Inicio (`/`)                      | Hero `<h1>`              | Carga de la página     | Encabezado visible; contiene "atesoran" y "cariño"                                                                |
| Inicio (`/`)                      | Logo (imagen)            | Imagen real            | `complete && naturalWidth > 0` (carga de verdad)                                                                  |
| Inicio (`/`)                      | CTA "Ver catálogo"       | href + clic            | `href="/catalogo"`; navega a `/catalogo` y muestra heading "Catálogo"                                             |
| Inicio (`/`)                      | Secciones                | Presencia              | «Lo más nuevo», «Colecciones por serie» o «Por categoría» y «Preventas por cerrar» o «En preventa» visibles      |
| Inicio (`/`)                      | Dos puertas              | href                   | `/catalogo?disponibles=1` («En existencia») y `/catalogo?preventa=1` («Preventas»)                                |
| Inicio (`/`)                      | Tarjeta de Lo más nuevo  | href + clic            | href `^/producto/…`; navega a la ficha y muestra su `<h1>`                                                        |
| Inicio (`/`)                      | Enlaces para explorar    | href + clic            | Cada uno `^/catalogo?categoria=…` o `^/catalogo?franquicia=…`; el primero navega correctamente                                   |
| Inicio (`/`)                      | Franja de confianza      | Presencia              | "Envío a todo México", "Pagos seguros", "Atención cercana" visibles                                               |
| Catálogo (`/catalogo`)            | Encabezado + grilla      | Carga                  | Heading "Catálogo"; ≥1 tarjeta `^/producto/…`                                                                     |
| Catálogo (`/catalogo`)            | Miga "Inicio"            | href + clic            | `href="/"`; navega al inicio                                                                                      |
| Catálogo (`/catalogo`)            | Tarjetas                 | href + CTA             | Cada href `^/producto/[slug]`; CTA "Agregar al carrito"/"Reservar"                                                |
| Catálogo (`/catalogo`)            | Imagen/emoji de tarjeta  | Imagen real + clic     | Si hay `<img>`, carga de verdad; navega a la ficha de esa tarjeta                                                 |
| Catálogo (`?categoria=figuras`)   | Filtro categoría         | Filtrar por URL        | Heading "Figuras"; conteo > 0 y ≤ total sin filtro                                                                |
| Catálogo (`/catalogo`)            | Filtro lateral categoría | Clic                   | URL pasa a contener `categoria=…`                                                                                 |
| Catálogo (`?preventa=1`)          | Filtro preventa          | Filtrar por URL        | Conteo > 0 y ≤ total; toda tarjeta lleva etiqueta "Preventa"                                                      |
| Catálogo (`?orden=precio_asc`)    | Orden por precio         | Ordenar por URL        | Heading "Catálogo"; grilla > 0; opción "Precio: menor a mayor" visible                                            |
| Catálogo (`?categoria=no-existe`) | Estado vacío             | Categoría inexistente  | Mensaje "No hay productos…"; 0 tarjetas                                                                           |
| Producto (desde catálogo)         | Primera tarjeta          | Navegación real        | Llega a `/producto/[slug]`; `<h1>` visible; miga "Inicio" → `/`                                                   |
| Producto (simple)                 | Nombre/precio/disp./CTA  | Ficha completa         | Heading nombre; precio `$d,ddd.dd`; "Disponibilidad:"; CTA "Agregar al carrito" habilitado; link WhatsApp `wa.me` |
| Producto (simple)                 | Miga de categoría        | Clic                   | Navega a `/catalogo?categoria=…`                                                                                  |
| Producto (variantes)              | Selección de variante    | Elegir color           | Antes: CTA "Elige una opción" deshabilitado. Después: CTA "Agregar al carrito" habilitado y muestra "N piezas"    |
| Producto (preventa)               | CTA + términos           | Ficha de preventa      | Distintivo "Preventa"; CTA "Apartar con $X" habilitado; texto de "anticipo"                                |
| Producto (simple)                 | Galería                  | Imagen/emoji           | Si hay `<img>`, visible y carga de verdad                                                                         |
| Producto (simple)                 | Control de cantidad      | Incrementar            | "−" deshabilitado en 1; tras "+" se habilita                                                                      |
| Login (`/login`)                  | Título + campos          | Carga                  | Heading "Iniciar sesión"; campos Correo y Contraseña; botón "Iniciar sesión"                                      |
| Login (`/login`)                  | Enlace a registro        | Clic                   | "Regístrate" → `/registro`; heading "Crear cuenta"                                                                |
| Login (`/login`)                  | Envío vacío              | Submit sin datos       | No navega (sigue en `/login`); campo Correo requerido e inválido (mensaje nativo)                                 |
| Login (`/login`)                  | Falta contraseña         | Submit con sólo correo | No navega; campo Contraseña inválido                                                                              |
| Registro (`/registro`)            | Título + campos          | Carga                  | Heading "Crear cuenta"; campos Nombre, Correo, Contraseña; botón "Crear cuenta"                                   |
| Registro (`/registro`)            | Enlace a login           | Clic                   | "Inicia sesión" → `/login`; heading "Iniciar sesión"                                                              |
| Registro (`/registro`)            | Envío vacío              | Submit sin datos       | No navega; campo Correo requerido e inválido                                                                      |
| Registro (`/registro`)            | Contraseña corta         | Submit con pass "123"  | No navega; campo Contraseña inválido (minLength=8)                                                                |
| Header                            | Logo                     | href + imagen + clic   | `href="/"`; imagen carga de verdad; desde `/catalogo` regresa a `/`                                               |
| Header                            | Buscador                 | Presencia              | Textbox "Buscar productos" visible                                                                                |
| Header                            | Íconos                   | href                   | ♡ → `#`; 👤 → `/cuenta`; 🛒 → `/carrito`                                                                          |
| Header                            | Nav de categorías        | href de enlaces        | "Catálogo" → `/catalogo`; "Preventas" → `/catalogo?preventa=1`; categorías `^/catalogo?categoria=…`               |
| Header                            | "Catálogo" (nav)         | Clic                   | Navega a `/catalogo`; heading "Catálogo"                                                                          |
| Header                            | "Preventas" (nav)        | Clic                   | Navega a `/catalogo?preventa=1`                                                                                   |
| Header                            | Categoría (nav)          | Clic                   | URL pasa a `/catalogo?categoria=…`                                                                                |
| Footer                            | Columnas                 | Presencia              | Headings "Tienda", "Ayuda", "Legal" visibles                                                                      |
| Footer                            | Enlaces + WhatsApp + ©   | Presencia              | Enlaces representativos visibles; botón WhatsApp; todo enlace con `href`; "© 2026 Saskesita"                      |
