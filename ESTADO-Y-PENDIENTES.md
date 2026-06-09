# Saskesita — Estado del proyecto y pendientes

_Última actualización: 9 de junio de 2026 (Iteración 2: carrito + checkout)._
_Este archivo es el punto de partida para retomar. Ábrelo primero._

---

## 🟢 Cómo retomar mañana (resumen rápido)

El proyecto **Saskesita** (tienda online de coleccionables japoneses) ya tiene:
- Diseño aprobado y rediseñado al **estilo kawaii** (rosa pastel + tipografía redonda + íconos + logo).
- **App real** funcionando en local (Next.js + Supabase) con **inicio, catálogo, ficha de producto, y ahora el flujo completo de compra**: agregar al carrito → carrito → checkout → confirmación, **probado de punta a punta** en el navegador.
- **Propuesta visual completa** para la clienta (PDF + HTML de 26 pantallas).
- Todo respaldado en **GitHub**.

**Lo único que falta para cerrar las observaciones del cliente:** que pases los **10 stickers de Saskesita** (PNG con fondo transparente).
**Lo siguiente en construcción:** panel de administración (necesita la `service_role` key) y el área de cuenta del cliente con puntos funcionales.

👉 **Decisión para retomar:** ¿integramos los stickers (si ya los tienes) o seguimos con el **panel admin** (requiere que agregues la `service_role` a `.env.local`) o el **área de cuenta del cliente**?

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
- **Auth + RBAC + 2FA** (estructura lista): login/registro con Google/Facebook, panel protegido `/panel`, roles administradora/auxiliar/almacén.
- Corregida una vulnerabilidad de Open Redirect en el login.

### Base de datos (Supabase)
- Proyecto **conectado** (vía integración MCP). 20 tablas + RLS + datos de prueba aplicados y verificados.
- Tablas de **puntos** ya preparadas (para activar la lógica con el checkout).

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
| 4 | Stickers de Saskesita (en vez de ✓/⏳) | ⏳ **Pendiente** |

---

## ⏳ PENDIENTES (lo que sigue)

### Requiere algo de TI (Charly)
1. **Stickers (observación #4):** pasar los **10 stickers en PNG con fondo transparente**. Sugerencia: ponerlos en `saskesita/public/stickers/` y avisarme. Se usarán en confirmación de pedido, pago en validación y devoluciones.
2. **`service_role` key de Supabase** (para el panel admin / escrituras): en Supabase → Project Settings → API → copiar la **service_role** (secreta) y pegarla en `saskesita/.env.local` (variable `SUPABASE_SERVICE_ROLE_KEY=`). **No me la mandes por chat.**

### Construcción pendiente (código)
3. **Panel admin funcional** (Parte B): productos, inventario con ajuste rápido, **validación de pagos** (donde se descuenta el inventario y se confirma el pedido), pedidos, envíos — necesita la `service_role` key del punto 2.
4. **Área de cuenta del cliente** (mis pedidos, preventas, datos) + **puntos funcionales** (ganar 1% / canjear) — ya hay flujo de pedidos sobre el que apoyarse.
5. **Vincular un usuario de Auth** a la tabla `usuarios_admin` para poder probar el login del panel.
6. **Pasarela de pago real**: Mercado Pago / SPEI automático aún no están integrados (el checkout ya registra el pedido y muestra instrucciones; falta conectar el proveedor). Transferencia manual y contra entrega ya funcionan a nivel de flujo.

### ✅ Cerrado en la Iteración 2 (9-jun)
- Carrito + checkout + confirmación (compra de invitado), probado end-to-end.
- Botones de maqueta en pastilla rosa (observación cosmética #7).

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
| Variables locales | `saskesita/.env.local` (NO se sube al repo; tiene URL + anon key; falta service_role) |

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
