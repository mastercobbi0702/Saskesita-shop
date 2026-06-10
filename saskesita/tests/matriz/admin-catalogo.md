# Matriz de pruebas — Panel admin: Dashboard, Productos e Inventario (sesión de administradora)

Specs:
- `tests/admin-dashboard.admin.spec.ts` — `/panel`
- `tests/admin-productos.admin.spec.ts` — `/panel/productos` y `/panel/productos/nuevo`
- `tests/admin-inventario.admin.spec.ts` — `/panel/inventario`

Proyecto Playwright: `admin` (reutiliza la sesión de administradora preparada por
`auth.setup.ts`, guardada en `tests/.auth/admin.json`). NO hay login en los specs:
`page.goto("/panel/...")` ya entra autenticado.

**REGLA DE ORO: NO MUTAR la base de datos.** Es la BD real con datos semilla. Las
pruebas solo navegan, verifican presencia/estructura y validación de formularios.
No crean productos, no guardan productos, no persisten ajustes de inventario. Los
conteos usan aserciones relativas (≥ 1) para no romperse si cambian los datos
semilla.

| Página | Elemento | Caso | Resultado esperado |
|---|---|---|---|
| Dashboard `/panel` | Saludo | Cargar `/panel` | `<h1>` con "Hola, …" visible y subtítulo "Este es el resumen de tu tienda" |
| Dashboard `/panel` | Sidebar (enlaces) | Cargar `/panel` | El `<aside>` muestra los enlaces del panel con su href: Dashboard→`/panel`, Inventario→`/panel/inventario`, Pedidos→`/panel/pedidos`, Validación de pagos→`/panel/validacion-pagos`, Envíos→`/panel/envios`, Productos→`/panel/productos`, Clientes→`/panel/clientes`, Reportes→`/panel/reportes`, Configuración→`/panel/configuracion` |
| Dashboard `/panel` | Sidebar (navegación) | Clic en cada enlace ≠ `/panel` | Navega a la ruta correspondiente (la URL coincide con el href) |
| Dashboard `/panel` | 4 tarjetas de métricas | Cargar `/panel` | Cada tarjeta (Pedidos por validar→`/panel/validacion-pagos`, Pedidos totales→`/panel/pedidos`, Productos activos→`/panel/productos`, Variantes con stock bajo→`/panel/inventario`) es un enlace a su sección y muestra un valor numérico |
| Dashboard `/panel` | Tarjeta de métrica (navegación) | Clic en "Productos activos" | Navega a `/panel/productos` |
| Dashboard `/panel` | Sección "Pedidos por estado" | Cargar `/panel` | `<h2>` "Pedidos por estado" visible y texto "… piezas en inventario en total" |
| Productos `/panel/productos` | Tabla de catálogo | Cargar la página | Tabla visible con columnas "Producto" y "Estado"; al menos 1 fila de datos (≥ 1 en `tbody`) |
| Productos `/panel/productos` | Botón "Nuevo producto" (enlace) | Cargar la página | El enlace "+ Nuevo producto" tiene href `/panel/productos/nuevo` |
| Productos `/panel/productos` | Botón "Nuevo producto" (navegación) | Clic en "Nuevo producto" | Navega a `/panel/productos/nuevo` y muestra `<h1>` "Nuevo producto" |
| Productos `/panel/productos` | Enlaces "Editar" por fila | Cargar la página | Existe ≥ 1 enlace "Editar"; su href cumple `/panel/productos/<id>/editar` |
| Productos `/panel/productos` | "Editar" (navegación) | Clic en el primer "Editar" | Navega a la ruta `/panel/productos/<id>/editar` correspondiente |
| Nuevo producto `/panel/productos/nuevo` | Campos básicos | Cargar la página | Visibles: Nombre del producto, Slug (URL), Categoría (select con ≥ 2 opciones reales), Precio base, Estado, Descripción |
| Nuevo producto `/panel/productos/nuevo` | Selector Estado | Cargar la página | Opciones Borrador, Activo e Inactivo presentes |
| Nuevo producto `/panel/productos/nuevo` | Sección "Imágenes del producto" | Cargar la página | Etiqueta "Imágenes del producto" visible y botón "+ Imagen" presente |
| Nuevo producto `/panel/productos/nuevo` | Checkbox Preventa | Activar el checkbox | El checkbox arranca desmarcado; al marcarlo aparecen "% de anticipo" y "Fecha estimada de llegada" (estado local del form, no muta) |
| Nuevo producto `/panel/productos/nuevo` | Tabla de variantes | Cargar la página | Tabla con columnas Talla, Color, SKU, Stock, Precio; botón "+ Agregar variante" presente |
| Nuevo producto `/panel/productos/nuevo` | Agregar/quitar variante | + Agregar variante ×2, luego Quitar variante | Filas pasan de 1 → 2 → 3 y vuelven a 2 (estado local del form, no muta BD) |
| Nuevo producto `/panel/productos/nuevo` | Botones de acción | Cargar la página | Botones "Cancelar" y "Crear producto" visibles |
| Nuevo producto `/panel/productos/nuevo` | Validación Nombre vacío | Nombre vacío + clic "Crear producto" | Muestra "El nombre del producto es obligatorio." y permanece en `/panel/productos/nuevo` (NO crea producto) |
| Inventario `/panel/inventario` | Encabezado | Cargar la página | `<h1>` "Inventario" visible y subtítulo "… cada cambio queda registrado" |
| Inventario `/panel/inventario` | Lista de variantes | Cargar la página | ≥ 1 elemento de lista; la primera variante muestra su producto y la etiqueta "Stock" |
| Inventario `/panel/inventario` | Controles de ajuste rápido | Cargar la página | Cada variante tiene botones "Sumar uno"/"Restar uno", selector de motivo (Ajuste/Reabasto/Merma) y botón "Guardar" deshabilitado mientras delta = 0 |
| Inventario `/panel/inventario` | Stepper (sin guardar) | Sumar uno y luego restar uno | Al sumar, "Guardar" se habilita y aparece "(+1)"; al restar, vuelve a deshabilitarse. NO se pulsa "Guardar": la BD queda intacta |
| Inventario `/panel/inventario` | Resaltado de stock bajo (≤ 3) | Cargar la página | Si hay aviso "… variante(s) con stock bajo", existe ≥ 1 insignia "Bajo" y el aviso menciona el umbral 3; si no hay aviso, no hay insignias "Bajo" |
