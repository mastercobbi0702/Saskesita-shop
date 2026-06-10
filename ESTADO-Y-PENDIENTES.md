# Saskesita — Estado del proyecto y pendientes

_Última actualización: 9 de junio de 2026 (Iteración 8: suite de pruebas E2E)._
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

**Login de la dueña ya creado y enlazado:** `saskesiita@gmail.com` (rol administradora). Entra en `/login` → te lleva a `/panel`.

**Registro de clientes:** ya funciona de inmediato — el correo se **autoconfirma** y al registrarse la persona queda con sesión y va a `/cuenta` (probado). Más adelante, si quieres correos reales de confirmación, se configura Resend.

**Mercado Pago:** ya está **integrado** (Checkout Pro), apagado hasta que pegues el token. Para activarlo: crea tu cuenta de Mercado Pago, copia el **Access Token de PRUEBA (sandbox)** y ponlo en `saskesita/.env.local` como `MERCADOPAGO_ACCESS_TOKEN=...`. Con eso, al pagar con Mercado Pago el checkout redirige a su pasarela. Para que el pago se confirme solo (webhook) hace falta además `SUPABASE_SERVICE_ROLE_KEY` y una **URL pública** (al desplegar); mientras tanto puedes confirmar el pago desde el panel (Validación de pagos).

🌐 **EN VIVO:** la tienda ya está **desplegada y pública** en **https://saskesita-shop.vercel.app** (Vercel, plan gratuito). Verificado: carga, trae datos reales de Supabase y se ve bien. El login de admin (`saskesiita@gmail.com`) funciona ahí también.

👉 **La tienda y el panel están completos, probados y publicados.** Lo que queda es opcional/externo: pegar el token de Mercado Pago (ahora ya hay URL pública para el webhook) y, cuando haya dominio propio, la confirmación de correo real.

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
| 4 | Stickers de Saskesita | ✅ Hecho (10 stickers die-cut/transparentes, rotando por transacción en confirmación y "Mis pedidos") |

---

## ⏳ PENDIENTES (lo que sigue)

### Requiere algo de TI (Charly), opcional
1. **Activar Mercado Pago:** pega tu `MERCADOPAGO_ACCESS_TOKEN` (sandbox) en `saskesita/.env.local`. Ya está integrado (Checkout Pro); sin token, el checkout muestra instrucciones de pago como hasta ahora. (Auto-confirmación por webhook: requiere además `SUPABASE_SERVICE_ROLE_KEY` + URL pública al desplegar.)
2. **Correos reales — DECIDIDO: registro inmediato por ahora** (no hay dominio aún). Sin dominio verificado, Resend solo entrega al propio correo del dueño, así que la confirmación obligatoria bloquearía a clientes reales. **Cuando Saskesita tenga dominio** (ej. `saskesita.shop`), activamos la confirmación real:
   - El usuario ya tiene cuenta de Resend (compartida con otro proyecto). Crear una **API key dedicada** ("Saskesita", permiso **Sending access**).
   - Verificar el dominio en Resend (DNS) → enviar desde `hola@saskesita.shop`.
   - Supabase → Authentication → SMTP: host `smtp.resend.com`, port `465`, user `resend`, pass = API key; Sender `hola@saskesita.shop`. Confirm email = ON. URL Configuration → Redirect URLs: `http://localhost:3000/auth/callback` (+ la de producción).
   - **Yo (5 min):** quitar el trigger `auto_confirmar_email` (migración 0007) y ajustar el mensaje de registro a "revisa tu correo". El callback (`/auth/callback`) **ya soporta** el enlace de confirmación (`token_hash`/`verifyOtp`, commit `c015640`).

### Construcción pendiente (código, menor)
3. **Detalle de pedido del cliente:** en `/cuenta`, "Ver detalle" apunta a `/confirmacion/[numero]`; conviene una página de detalle propia para clientes con sesión.
4. Cosmético menor: en `/panel/pedidos` los números de los pedidos **semilla** salen con doble `#` (`##1001`) porque el dato semilla ya trae `#` (los pedidos reales `SK-#####` salen bien).
5. Detalle: la edición de producto en el panel no es 100% transaccional (MVP); el alta sí limpia si algo falla.

### ✅ Cerrado en las Iteraciones 2–4 (9-jun)
- **It. 2:** carrito + checkout + confirmación (compra de invitado), end-to-end. Botones de maqueta en pastilla rosa (#7).
- **It. 3:** panel admin + área de cuenta + puntos (ganar/canjear). Login por rol. Acceso admin por RLS (sin service_role).
- **It. 4:** stickers **die-cut** rotando por transacción (obs. #4 cerrada); **saldo a favor aplicable en el checkout** (ciclo de puntos cerrado: ganar → canjear → usar); **panel completo** (alta/edición de productos, estado/guía de envíos + bandeja, configuración, clientes, reportes). Verificado E2E (incluida creación real de producto vía RLS).
- **It. 5:** **registro inmediato** (autoconfirmación de correo, trigger; al registrarse → sesión → /cuenta, probado E2E); **Mercado Pago integrado** (Checkout Pro: preferencia + redirección + webhook que confirma vía `confirmar_pago_externo`/service_role), apagado hasta poner el token. Migraciones `0007` (auto-confirmar) y `0008` (confirmar pago externo).
- **It. 6:** **DESPLIEGUE PÚBLICO** en Vercel (plan gratuito) → **https://saskesita-shop.vercel.app**. Proyecto Vercel `pensionados-projects/saskesita-shop`, root = carpeta `saskesita/`. Variables en Vercel: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL`. Verificado: home + catálogo con datos reales.
- **It. 7:** **Imágenes de producto** (migración `0009`): el panel sube fotos a Supabase Storage (bucket `productos`, lectura pública / escritura solo admin) y la tienda las muestra en tarjetas y ficha (con respaldo al emoji). Verificado E2E (subida → guardado → visualización). Publicado en vivo.
- **It. 8–9:** **Suite de pruebas automatizadas E2E** con Playwright (`@playwright/test`) — **149 casos, 100% en verde** (tienda pública, carrito/checkout, mi cuenta, **panel admin con sesión**, guardias). Matriz en `saskesita/tests/MATRIZ-DE-PRUEBAS.md`. Correr con `npm run test:e2e`. Credenciales de prueba en `saskesita/.env.test.local` (fuera del repo): `qa.cliente@saskesita.test` y `qa.admin@saskesita.test`. **Las pruebas encontraron un bug real ya corregido:** `/panel/configuracion` daba HTTP 500 (Server Component llamaba helpers de un módulo `"use client"`; movidos a `lectura-config.ts`). También se aplicó la mejora de accesibilidad (`aria-label` en ♡/👤). Todo republicado en vivo.

---

## 📁 Dónde está todo

| Cosa | Ruta / enlace |
|------|---------------|
| App (código) | `saskesita/` — correr con `cd saskesita && npm run dev` → http://localhost:3000 |
| Maquetas + propuesta | `maquetas/` (PDF, `propuesta-completa.html`, capturas en `maquetas/capturas/`) |
| Observaciones del cliente | `observaciones.docx` |
| Scripts (PDF, restyle) | `herramientas/` (ver `herramientas/LEEME.md`) |
| **Sitio en vivo** | **https://saskesita-shop.vercel.app** (Vercel, gratis) |
| GitHub | https://github.com/mastercobbi0702/Saskesita-shop (rama `main`) |
| Vercel | proyecto `pensionados-projects/saskesita-shop` (root: carpeta `saskesita/`) |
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

# Correr la suite de pruebas E2E (92 casos)
npm run test:e2e

# Volver a publicar a producción (Vercel) tras cambios
vercel --prod --yes --scope pensionados-projects --cwd ~/Desktop/Proyectos/saskesitashop/saskesita

# Regenerar el PDF de la propuesta (ver herramientas/LEEME.md)
```

### Recomendado (cuando puedas), en el panel de Supabase
Authentication → URL Configuration:
- **Site URL:** `https://saskesita-shop.vercel.app`
- **Redirect URLs:** agregar `https://saskesita-shop.vercel.app/auth/callback` (y conservar `http://localhost:3000/auth/callback`).
Hoy el login con correo/contraseña funciona sin esto; importa para login social, confirmación de correo y recuperación de contraseña.

## 📌 Reglas de negocio ya definidas (para no re-preguntar)
- **Preventa:** anticipo configurable por producto (30/50/100%); 7 días para liquidar; si no, el anticipo se vuelve **saldo a favor** (crédito, no efectivo).
- **Envío:** tarifa fija por paquetería (Estafeta $250 / FedEx $300 / Correos $100); gratis ≥ $5,000.
- **Pagos:** Mercado Pago (tarjeta/MSI/OXXO), SPEI automático, transferencia manual con comprobante, contra entrega (solo Acapulco).
- **Puntos:** ganas **1% en puntos** por compra (1 punto por cada $100); **1 punto = $1** de descuento; canjeables por descuentos o artículos exclusivos.
- **Inventario único** (web + bazares). **Sin CFDI, sin video.**
