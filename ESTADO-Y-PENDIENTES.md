# Saskesita — Estado del proyecto y pendientes

_Última actualización: 9 de junio de 2026 (Iteración 3: panel admin + cuenta + puntos)._
_Este archivo es el punto de partida para retomar. Ábrelo primero._

---

## 🟢 Cómo retomar mañana (resumen rápido)

El proyecto **Saskesita** (tienda online de coleccionables japoneses) ya tiene:
- Diseño aprobado y rediseñado al **estilo kawaii** (rosa pastel + tipografía redonda + íconos + logo).
- **App real** funcionando en local (Next.js + Supabase) con **inicio, catálogo, ficha de producto, y ahora el flujo completo de compra**: agregar al carrito → carrito → checkout → confirmación, **probado de punta a punta** en el navegador.
- **Propuesta visual completa** para la clienta (PDF + HTML de 26 pantallas).
- Todo respaldado en **GitHub**.

- **Tienda + cuenta + panel admin** construidos y probados: compra de invitado y con sesión, **área de cuenta del cliente** (pedidos, preventas/saldo, puntos, datos) y **panel de administración** funcional (dashboard, pedidos, validación de pagos, inventario, productos).
- **Los 10 stickers** de la mascota ya están **extraídos y separados** en `saskesita/public/stickers/saskesita-01…10.png` (falta integrarlos en la UI).

🎉 **Buena noticia:** el panel admin **NO necesita la `service_role` key** — usa políticas RLS por rol (`es_admin()`) sobre el cliente normal. Más seguro y sin claves secretas que pegar.

👉 **Decisión para retomar:** ¿(a) **integrar los stickers** en la UI (reemplazar ✓/⏳ en confirmación/validación/devoluciones), (b) **aplicar saldo/puntos en el checkout** (cerrar el ciclo de puntos), o (c) **conectar Mercado Pago** (pasarela real)? También falta el **alta/edición de producto** en el panel y crear **tu login de admin** (ver abajo).

---

## ✅ Lo que YA está hecho

### Proceso y diseño
- Proceso de 10 fases (requerimientos → diseño → arquitectura → backlog → QA → DevOps → costos → gobierno) **aprobado**.
- Dirección visual: **giro kawaii (Camino B)** por observaciones de la clienta.
  - Fondo **rosa pastel** (`#FBEAF0`), texto ciruela (`#3A2F33`), acento **rosa vivo** (`#E484A8`), dorado puntual.
  - Tipografía redonda: **Quicksand** (títulos) + **Nunito** (texto).
  - **Logo real** del cliente integrado (encabezados, sidebar del panel, favicon).
  - **Íconos line-art** por categoría (figura, blind box con "?", peluche, etc.).

### App real (carpeta `saskesita/`)
- Next.js 16 + React 19 + TypeScript + Tailwind v4 + Supabase.
- **Páginas con datos reales de Supabase:** `/` (inicio), `/catalogo` (con filtros), `/producto/[slug]` (variantes, precio, stock, preventa).
- **Flujo de compra completo (Iteración 2, 9-jun):**
  - **Carrito** en cliente con persistencia en `localStorage` (sobrevive recargas y navegación), ícono con globo de conteo en el Header.
  - **Agregar al carrito** desde la ficha: elegir variante (talla/color) + cantidad; precio reactivo.
  - **`/carrito`**: renglones, cambiar cantidad, quitar, resumen con anticipo de preventa.
  - **`/checkout`**: datos + envío (paquetería con tarifa real; **envío gratis ≥ $5,000**) + método de pago; totales en vivo; "contra entrega" solo si el CP es de Acapulco.
  - **`/confirmacion/[numero]`**: resumen, instrucciones de pago por método (CLABE para transferencia/SPEI), dirección.
  - **Seguridad:** el alta de pedido usa funciones **SECURITY DEFINER** (`crear_pedido`, `obtener_pedido_publico`, `obtener_config_publica`) — el invitado compra **sin** exponer la `service_role`, y los **precios/stock/tarifas se validan en el servidor** (nunca se confía en el cliente). La lectura del pedido se protege con número + correo.
  - ⚠️ **Nota:** por ahora el pedido NO descuenta inventario al crearse (se hará en la validación de pago, en el panel admin). Es intencional para el MVP.
- **Área de cuenta del cliente (Iteración 3, 9-jun) — `/cuenta`:** Mis pedidos, Mis preventas y saldo, **Mis puntos** (saldo real + canje a saldo a favor + historial), Mis datos (con edición de nombre/teléfono). Protegida por sesión.
- **Panel de administración (Iteración 3) — `/panel`:** dashboard con métricas reales, pedidos + detalle, **validación de pagos** (aprobar/rechazar → descuenta inventario), inventario con ajuste rápido, productos, y placeholders para envíos/clientes/reportes/configuración. Acceso por rol (administradora/auxiliar/almacén).
- **Puntos funcionales:** se ganan **al comprar con sesión** (1 punto por cada $100); se **canjean** a saldo a favor. (Aplicar el saldo/puntos en el pago es el siguiente paso.)
- **Login por rol:** admin → `/panel`, cliente → `/cuenta`. El acceso admin usa **RLS por rol (`es_admin()`)**, sin `service_role`.
- **Auth + RBAC + 2FA** (estructura lista): login/registro con Google/Facebook, roles administradora/auxiliar/almacén.
- Corregida una vulnerabilidad de Open Redirect en el login.

### Base de datos (Supabase)
- Proyecto **conectado** (vía integración MCP). 20 tablas + RLS + datos de prueba aplicados y verificados.
- Migraciones versionadas en `saskesita/supabase/migrations/` (`0001`–`0005`). La `0004` = funciones de checkout; la `0005` = RLS de admin + cuenta + puntos + acciones (validar_pago, ajustar_inventario, canjear_puntos).
- **Funciones clave (SECURITY DEFINER):** `crear_pedido`, `obtener_pedido_publico`, `obtener_config_publica`, `es_admin`, `crear_cliente_para_usuario` (trigger), `canjear_puntos`, `validar_pago`, `ajustar_inventario`. Probadas con sesiones JWT simuladas.

### Propuesta para la clienta (carpeta `maquetas/`)
- **`Propuesta-Saskesita.pdf`** — 26 páginas (portada + 25 pantallas), estilo kawaii. **Para enviar por WhatsApp/correo.**
- **`propuesta-completa.html`** — las 25 pantallas en una sola página para ver en computadora.
- 25 maquetas HTML individuales (tienda, mi cuenta, panel admin) + la nueva `cuenta-puntos.html`.

### Observaciones del cliente (de `observaciones.docx`)
| # | Observación | Estado |
|---|-------------|:--:|
| 1 | Íconos de categoría line-art | ✅ Hecho |
| 2 | Fondo rosa pastel | ✅ Hecho |
| 3 | Tipografía redonda (Quicksand + Nunito) | ✅ Hecho |
| 5 | Sección de puntos en el perfil | ✅ Hecho (maqueta) |
| 7 | Botones de maqueta en pastilla rosa (cosmético) | ✅ Hecho |
| 4 | Stickers de Saskesita (en vez de ✓/⏳) | 🟡 Extraídos (`public/stickers/`); falta integrarlos en la UI |

---

## ⏳ PENDIENTES (lo que sigue)

### Requiere algo de TI (Charly)
1. **Crear tu login de administradora:** entra a `http://localhost:3000/registro` y crea tu cuenta (correo + contraseña). Luego avísame el correo y yo lo enlazo a `usuarios_admin` con un `UPDATE` (o corre tú: `update usuarios_admin set auth_user_id = (select id from auth.users where email='TU_CORREO') where rol='administradora';`). Con eso tu cuenta entra al panel. **Ya NO necesitas la `service_role` key.**
2. **(Opcional) Stickers transparentes:** los 10 stickers ya están separados pero con **fondo blanco** (tal cual venían). Si los quieres con fondo transparente para la UI, pásamelos o dime y los proceso.

### Construcción pendiente (código)
3. **Integrar los stickers** en la UI: reemplazar los ✓/⏳ por los stickers en confirmación de pedido, validación de pago y devoluciones.
4. **Cerrar el ciclo de puntos/saldo:** aplicar el **saldo a favor / puntos como descuento en el checkout** (hoy se ganan y se canjean a saldo, pero el saldo aún no se descuenta al pagar).
5. **Pasarela de pago real**: integrar **Mercado Pago** / SPEI automático (hoy el checkout registra el pedido y muestra instrucciones; transferencia manual y contra entrega ya funcionan a nivel de flujo).
6. **Completar el panel:** alta/edición de producto, cambio de estado/guía de envío en el detalle de pedido, y las secciones envíos/clientes/reportes/configuración (hoy son placeholders).
7. **Detalle de pedido del cliente:** en `/cuenta`, "Ver detalle" apunta a `/confirmacion/[numero]`; conviene una página de detalle propia para clientes con sesión.
8. Cosmético menor: en `/panel/pedidos` los números de los pedidos semilla salen con doble `#` (`##1001`) porque el dato semilla ya trae `#`.

### ✅ Cerrado en las Iteraciones 2–3 (9-jun)
- **It. 2:** carrito + checkout + confirmación (compra de invitado), end-to-end. Botones de maqueta en pastilla rosa (#7).
- **It. 3:** panel admin + área de cuenta + puntos (ganar/canjear). Login por rol. Acceso admin por RLS (sin service_role). Stickers extraídos.

---

## 📁 Dónde está todo

| Cosa | Ruta / enlace |
|------|---------------|
| App (código) | `saskesita/` — correr con `cd saskesita && npm run dev` → http://localhost:3000 |
| Maquetas + propuesta | `maquetas/` (PDF, `propuesta-completa.html`, capturas en `maquetas/capturas/`) |
| Observaciones del cliente | `observaciones.docx` |
| Scripts (PDF, restyle) | `herramientas/` (ver `herramientas/LEEME.md`) |
| GitHub | https://github.com/mastercobbi0702/Saskesita-shop (rama `main`) |
| Supabase | Proyecto `hnhregqfoosabkworvgt` ("Saskesita-shop") |
| Variables locales | `saskesita/.env.local` (NO se sube al repo; tiene URL + anon key). La `service_role` **ya no es necesaria** (acceso admin por RLS). |
| Stickers | `saskesita/public/stickers/saskesita-01…10.png` (10 stickers de la mascota, separados de las hojas de la clienta) |

## 🛠️ Comandos útiles
```bash
# Correr la app en local
cd ~/Desktop/Proyectos/saskesitashop/saskesita
npm run dev            # abre http://localhost:3000

# Compilar (verificar que todo esté bien)
npm run build

# Regenerar el PDF de la propuesta (ver herramientas/LEEME.md)
```

## 📌 Reglas de negocio ya definidas (para no re-preguntar)
- **Preventa:** anticipo configurable por producto (30/50/100%); 7 días para liquidar; si no, el anticipo se vuelve **saldo a favor** (crédito, no efectivo).
- **Envío:** tarifa fija por paquetería (Estafeta $250 / FedEx $300 / Correos $100); gratis ≥ $5,000.
- **Pagos:** Mercado Pago (tarjeta/MSI/OXXO), SPEI automático, transferencia manual con comprobante, contra entrega (solo Acapulco).
- **Puntos:** ganas **1% en puntos** por compra (1 punto por cada $100); **1 punto = $1** de descuento; canjeables por descuentos o artículos exclusivos.
- **Inventario único** (web + bazares). **Sin CFDI, sin video.**
