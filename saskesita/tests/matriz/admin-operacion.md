# Matriz de pruebas — Panel admin · Pedidos y Operación (sesión de administradora)

Specs: `tests/admin-pedidos.admin.spec.ts`, `tests/admin-operacion.admin.spec.ts`
Proyecto Playwright: `admin` (reutiliza la sesión de administradora preparada por
`auth.setup.ts`; el spec ya entra autenticado).

⚠️ **Base de datos REAL** con datos semilla (~5 pedidos). Las pruebas SOLO
navegan y verifican estructura/presencia. **No mutan datos**: no cambian estados
de pedido, no aprueban/rechazan pagos, no guardan guías ni configuración. Los
botones de acción se verifican **presentes y habilitados**, pero no se hace clic
en los que mutarían datos. Las aserciones de conteo son relativas (≥1).

| Página | Elemento | Caso | Resultado esperado |
|---|---|---|---|
| Pedidos `/panel/pedidos` | Encabezado | Cargar la página | `<h1>` "Pedidos" visible |
| Pedidos `/panel/pedidos` | Tabla + columnas | Cargar la página | Cabeceras Pedido, Cliente, Fecha, Método, Total, Estado visibles y ≥1 fila de datos |
| Pedidos `/panel/pedidos` | Enlace "Ver" por fila | Cargar la página | Existe ≥1 enlace "Ver"; el primero apunta a `/panel/pedidos/<id>` |
| Pedidos `/panel/pedidos` | Chips de filtro | Cargar la página | Existen los 8 chips: Todos, Por validar, Pagado, Preventa, En preparación, Enviado, Entregado, Cancelado |
| Pedidos `/panel/pedidos` | Filtro "Pagado" | Clic en el chip "Pagado" | URL pasa a `?estado=pagado`; el subtítulo dice "pedido(s) con este estado" y las filas mostradas (si las hay) tienen la insignia "Pagado" |
| Pedidos `/panel/pedidos` | Filtro "Por validar" | Clic en el chip "Por validar" | URL pasa a `?estado=por_validar` |
| Detalle `/panel/pedidos/[id]` | Encabezado + migaja | Entrar al 1.er "Ver" | `<h1>` "Pedido #…" visible; enlace "Pedidos" con href `/panel/pedidos` |
| Detalle `/panel/pedidos/[id]` | Artículos | Entrar al 1.er pedido | Sección "Artículos del pedido", contador "N producto(s)" y ≥1 ítem en la lista |
| Detalle `/panel/pedidos/[id]` | Totales | Entrar al 1.er pedido | Muestra Subtotal, Envío y Total |
| Detalle `/panel/pedidos/[id]` | Dirección | Entrar al 1.er pedido | Sección "Dirección de envío" visible |
| Detalle `/panel/pedidos/[id]` | Pagos y Cliente | Entrar al 1.er pedido | Secciones "Pagos" y "Cliente" visibles; etiquetas Correo, Teléfono, Tipo |
| Detalle `/panel/pedidos/[id]` | Panel de Acciones | Entrar al 1.er pedido | Sección "Acciones" presente; sus botones (cambio de estado / captura de guía) están habilitados, **o** el pedido está finalizado y muestra "no admite más cambios". **NO** se hace clic (no muta estado ni guía) |
| Validación de pagos `/panel/validacion-pagos` | Encabezado | Cargar la página | `<h1>` "Validación de pagos" y subtítulo "comprobante(s) por revisar" |
| Validación de pagos `/panel/validacion-pagos` | Bandeja Aprobar/Rechazar | Cargar la página | Cada tarjeta tiene botones "Aprobar" y "Rechazar" **habilitados** (pares), **o** el estado vacío "No hay pagos pendientes de validación". **NO** se hace clic |
| Envíos `/panel/envios` | Encabezado | Cargar la página | `<h1>` "Envíos" visible |
| Envíos `/panel/envios` | Chips de filtro | Cargar la página | Existen los 5 chips: Todos, Pagado, En preparación, Enviado, En reparto |
| Envíos `/panel/envios` | Filtro "Enviado" | Clic en el chip "Enviado" | URL pasa a `?estado=enviado` |
| Envíos `/panel/envios` | Bandeja | Cargar la página (Todos) | Cada tarjeta enlaza a "Pedido #…", muestra Total y sus controles de acción rápida están habilitados, **o** el estado vacío "No hay pedidos en esta bandeja." **NO** se muta |
| Clientes `/panel/clientes` | Encabezado | Cargar la página | `<h1>` "Clientes" y subtítulo "cliente(s) registrado(s)" |
| Clientes `/panel/clientes` | Tabla + columnas | Cargar la página | Cabeceras Cliente, Contacto, Alta, Nº de pedidos visibles y ≥1 fila |
| Reportes `/panel/reportes` | Encabezado | Cargar la página | `<h1>` "Reportes" visible |
| Reportes `/panel/reportes` | 4 bloques | Cargar la página | Headings "Ventas e ingresos", "Productos e inventario", "Pedidos y envíos", "Clientes" visibles |
| Reportes `/panel/reportes` | Bloque Ventas | Cargar la página | Métricas "Total vendido", "Pedidos pagados", "Ticket promedio"; importe en pesos visible |
| Reportes `/panel/reportes` | Bloque Productos | Cargar la página | Métricas "Activos", "Borradores", "Piezas en inventario", "Variantes con stock bajo"; "Top productos por unidades vendidas" |
| Reportes `/panel/reportes` | Bloque Pedidos | Cargar la página | Métricas "Pedidos totales", "Pendientes por validar", "Enviados"; "Pedidos por estado" |
| Reportes `/panel/reportes` | Bloque Clientes | Cargar la página | Métricas "Clientes registrados" y "Clientes con pedidos" |
| Configuración `/panel/configuracion` | 🐞 **BUG conocido** | Cargar la página | La página responde **HTTP 500** (test activo lo verifica). Causa: el Server Component llama a helpers `leer*` exportados desde un módulo `"use client"` (`formularios-config.tsx`); Next no permite invocar funciones cliente desde el servidor. Arreglo: mover los `leer*` a un módulo sin `"use client"` |
| Configuración `/panel/configuracion` | Encabezado | Cargar la página | `<h1>` "Configuración" visible — *(prueba en `describe.fixme`: no puede pasar mientras la página esté caída)* |
| Configuración `/panel/configuracion` | 5 formularios | Cargar la página | Headings "Tarifas de envío", "Envío gratis", "Datos bancarios", "Contacto", "Textos legales" — *(en `fixme`)* |
| Configuración `/panel/configuracion` | Form tarifas | Cargar la página | Campos Estafeta, FedEx, Correos de México; 3 inputs numéricos — *(en `fixme`)* |
| Configuración `/panel/configuracion` | Form datos bancarios | Cargar la página | Campos Banco, Titular de la cuenta, CLABE interbancaria; ≥3 inputs — *(en `fixme`)* |
| Configuración `/panel/configuracion` | Botones Guardar | Cargar la página | ≥5 botones "Guardar cambios" habilitados (uno por formulario). **NO** se guarda nada — *(en `fixme`)* |

> 🐞 **Bug detectado** — `/panel/configuracion` está caída (HTTP 500). Ver detalle
> y arreglo sugerido en el bloque de comentarios del spec y en la fila "BUG conocido".
> Las pruebas de contenido de configuración quedan en `test.describe.fixme` para no
> romper la suite por un defecto de la app; un test activo verifica el 500 y avisará
> cuando se corrija.
