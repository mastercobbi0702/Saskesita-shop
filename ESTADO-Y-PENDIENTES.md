# Saskesita — Estado del proyecto y pendientes

_Última actualización: 13 de junio de 2026 (It. 30 — CUTOVER de confirmación de correo HECHO; + reserva de stock (It.29). El DESARROLLO y la CONFIGURACIÓN TÉCNICA están COMPLETOS — solo falta config/contenido del usuario para abrir). Ábrelo primero._

---

## 🔖 RETOMAR AQUÍ — fin del 12-jun-2026 (It. 27)

**Avances recientes (It. 27-30):**
- ✅ **CUTOVER DE CONFIRMACIÓN DE CORREO (It. 30, migración `0011` aplicada a la nube):** se eliminó el trigger `trg_auto_confirmar`. **Verificado** con signup de prueba en la nube: el registro nuevo ya NO da sesión inmediata, queda pendiente de confirmar y Supabase **envía el correo de confirmación** (`confirmation_sent_at` presente). Hallazgo: la versión actual del dashboard de Supabase **ya no muestra el toggle "Confirm email"** (las confirmaciones venían activas por default; solo está la plantilla "Confirm sign up" en Authentication → Emails). El registro de la app es adaptativo (muestra "revisa tu correo") y el callback maneja el enlace de confirmación. **El SMTP Resend ya entregaba** (recuperación de contraseña probada). Con esto, el cutover de correo está COMPLETO.
- ✅ **RESERVA DE STOCK anti-sobreventa en PRODUCCIÓN (It. 29, commit `714b18b`; migración `0015` en la nube):** al crear el pedido se reserva el stock de renglones no-preventa (valida disponible = `stock_actual − stock_reservado`, con FOR UPDATE); al pagar se materializa (`actual−=c, reservado−=c`); si no se paga (rechazo, cancelación, o **24h** sin pagar → cron horario `liberar_reservas_vencidas`) se libera. El catálogo muestra el DISPONIBLE; el panel ve el stock real. Modifica `crear_pedido`/`validar_pago`/`cancelar_pedido` (core) de forma aislada y validada: smoke SQL de los 7 escenarios (incl. **sobreventa bloqueada**) en local Y en la nube (con rollback) + 156 E2E. **Con esto, el desarrollo de FUNCIONALIDAD está COMPLETO.**
- ✅ **FUNCIONALIDAD DE PREVENTA en PRODUCCIÓN (It. 28, commit `f7839f4`; migración `0014` en la nube):** ciclo completo de preventa (el admin marca "lista para liquidar" → el cliente paga el saldo **subiendo comprobante** → el admin valida → se descuenta el stock → listo para enviar), **comprobantes de transferencia** (bucket privado `comprobantes` + subida del cliente + visor con URL firmada en el panel), **cancelación con reposición de stock** (movimiento inverso idempotente; se quitó el botón viejo que no reponía), y **vencimiento automático** (pg_cron diario en la nube: 7 días sin liquidar → saldo a favor). Construido por **8 agentes en 4 olas** (diseño → backend → UI cliente/admin → guía), validado por el coordinador: tsc/lint/build + **smoke SQL del ciclo real** (stock −1 al liquidar, +1 al cancelar, saldo→0) + **156/156 E2E**. NO toca `crear_pedido`/`validar_pago` (aislado). Guía nueva para la dueña: `PASOS-PARA-TI-FUNCIONALIDAD.md`.
- ✅ **Correo del dominio CERRADO (recibir + enviar):** los **3 MX de Zoho** quedaron en el apex (`mx.zoho.com 10 / mx2 20 / mx3 30`) + SPF `v=spf1 include:zoho.com ~all`; **recepción PROBADA** (correo de prueba llegó a `atencionclientes@`). Resend (envío del sistema) intacto (`send.*`, `resend._domainkey`, `_dmarc`). **Diferido por la dueña:** el **DKIM de Zoho** (TXT `<selector>._domainkey`, se genera en mailadmin.zoho.com → el TXT lo agrega ella en Neubox; mejora la entrega SALIENTE, no afecta recibir).
- ✅ **AUDITORÍA PRE-LANZAMIENTO desplegada a PRODUCCIÓN** (commits `65b4062` + `2da6d88` en `main`; migración **`0013_auditoria_pre_lanzamiento`** aplicada a la NUBE; páginas clave verificadas 200 en vivo). **8 agentes Opus** (4 diagnóstico + 4 implementación) sobre **31 archivos disjuntos**, validado por el coordinador: **tsc/lint/build limpios + 156/156 E2E verde + revisión visual**. Cerró:
  - 🔒 **Seguridad:** escalada de privilegios por rol (productos = solo administradora; envíos = admin/auxiliar); **contra entrega valida el CP en el servidor** (`0013`); **locks `FOR UPDATE`** anti-carrera en `canjear_puntos` y consumo de saldo a favor (`0013`); `signOut({scope:global})` tras restablecer contraseña; el callback resuelve destino por rol y fuerza `recovery → /restablecer`; **CSP Report-Only** de `script-src` sin `unsafe-inline` (ensayo, no bloquea).
  - 🧱 **Robustez:** reporte "total vendido" incluye pedidos cobrados en tránsito; webhook MP valida monto/moneda + fail-closed en prod; fin de la falsa alerta "el monto no coincide"; `connect-src` + Turnstile; **SPEI oculto** del checkout (sin flujo de conciliación todavía).
  - ♿ **A11y:** foco de teclado visible global; checkout con `autocomplete` + radios accesibles + `aria-live`; skip-link; emojis de iconos `aria-hidden`; `aria-current` en el panel; contraste `--gris` a AA (`#6E6469`).
  - 🎀 **Visual/móvil:** stickers en estados vacíos (carrito/favoritos/404/avatar de cuenta/hero); **buscador en móvil** (antes no existía); **panel admin responsive**.

**▶️ Siguiente paso EXACTO (pendientes reales):**
1. **Cutover de confirmación de correo (Paso 4):** aplicar **`0011_quitar_auto_confirmar.sql`** a la NUBE (quita el trigger auto-confirmar) + verificar **"Confirm email" ON** en Supabase Auth + probar un registro nuevo REAL (que llegue el correo de confirmación). **El SMTP ya funciona**; falta solo este cutover. Luego cambiar el contacto del sitio + `EMAIL_FROM` (Vercel) a `atencionclientes@`.
2. **DKIM de Zoho (opcional, saliente):** generarlo en mailadmin.zoho.com y agregar el TXT en Neubox.
3. **Lanzamiento (tareas de la dueña, `PASOS-PARA-TI.md`):** catálogo real, datos bancarios, textos legales, limpiar demo (incl. `SK-01008`), y opcionales (Turnstile, OAuth, Mercado Pago live, Supabase Pro).

**⚠️ Cuentas de PRUEBA:** `qa.admin@` y `qa.cliente@saskesita.test` en la NUBE tienen pass rotada (del diagnóstico previo); en LOCAL persisten OK (los E2E corren 156/156 verde contra la Supabase local en Docker). No afecta cuentas reales (admin real `saskesiita@gmail.com`).

**ℹ️ Verificación visual pendiente (menor):** que la dueña confirme el **panel admin en su celular** (entrar a `/panel` a 360 px). El resto (buscador móvil, stickers, contraste) ya verificado con capturas. Guía de la dueña: **`PASOS-PARA-TI.md`**.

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

👉 **La tienda, la cuenta y el panel están completos, probados (151 pruebas E2E verdes) y publicados.** Además ya hay **correos transaccionales** (Resend), **SEO/PWA**, **manejo de errores**, **páginas legales**, **recuperación de contraseña**, **detalle de pedido del cliente** y **banner de cookies**. Lo que queda se **difiere al final, antes de lanzar** (decisión del usuario, 11-jun): (a) **dominio + correo con el dominio**, y (b) **pagos en vivo** (Mercado Pago). Mientras, se avanza en **revisiones/QA y mejoras sin dependencias externas**.

---

## 🔚 PARA EL FINAL (antes de lanzar): dominio + correo + pagos
_Diferido por decisión del usuario (11-jun). No se toca hasta la fase de lanzamiento. Detalle del plan de dominio/correo abajo (dominio elegido `saskesitashop.com.mx` en Neubox; buzón Zoho)._

**Dominio ELEGIDO:** `saskesitashop.com.mx` (verificado **LIBRE** el 10-jun; combina con la marca "Saskesita-shop"). También están libres `saskesitashop.mx` y `saskesitashop.com` por si se quiere proteger la marca.
**Dónde comprarlo:** **Neubox** (registrador mexicano; paga en MXN con OXXO/SPEI/tarjeta). `.com.mx` ≈ **$169.90 + IVA** el 1er año (renueva **$319.90 + IVA**/año).

### Paso 1 — Comprar el dominio (lo hace Charly, ~10 min)
1. Entrar a https://neubox.com/encuentra-tu-dominio y buscar **`saskesitashop`** → elegir **`.com.mx`** → agregar al carrito.
2. ⚠️ En el checkout **RECHAZAR los upsells**: **NO** hosting (la tienda vive en Vercel), **NO** correo/email hosting (lo armamos nosotros). Dejar **solo el dominio**.
3. Pagar. Tener a la mano datos de la dueña (Amairani) por si `.com.mx` pide identificación.
4. Después, entrar al panel de Neubox → **Mis dominios → Administrar → Zona DNS** (ahí se pegan los registros del Paso 3).

### Paso 2 — Buzón: ✅ ZOHO MAIL (gratis) — ELEGIDO (11-jun)
Para **recibir y responder** como `hola@saskesitashop.com.mx` se usará **Zoho Mail (gratis)**: buzón real (enviar + recibir), web/app, hasta 5 cuentas. Una vez comprado el dominio: crear cuenta en Zoho → agregar el dominio → pegar en Neubox los registros que pida (TXT de verificación + **MX** + SPF/DKIM) → crear el buzón `hola@saskesitashop.com.mx`.
- (Descartada la opción B — reenvío Cloudflare.)
> Nota: los correos **automáticos** de la tienda (confirmación de pedido, etc.) los manda **Resend** en ambos casos; esto es solo el **buzón humano**.

### Paso 3 — Lo que hace Claude una vez comprado el dominio (te guío clic por clic)
1. **Conectar a Vercel:** agregar `saskesitashop.com.mx` al proyecto `saskesita-shop` (SSL automático) + registro DNS en Neubox que apunte a Vercel.
2. **Verificar el dominio en Resend:** pegar registros **DKIM/SPF/DMARC** en Neubox → poner `EMAIL_FROM="Saskesita <hola@saskesitashop.com.mx>"` en Vercel.
3. **SMTP de Supabase con Resend** (host `smtp.resend.com`, port `465`, user `resend`, pass = API key) → para que lleguen los correos de **confirmación de cuenta** y **recuperación de contraseña**.
4. **Activar confirmación de correo real:** quitar el trigger `auto_confirmar_email` (mig. `0007`) + ajustar el mensaje de registro a "revisa tu correo". El callback `/auth/callback` ya soporta el enlace (`token_hash`/`verifyOtp`).
5. **Actualizar URLs:** `NEXT_PUBLIC_SITE_URL=https://saskesitashop.com.mx` en Vercel + Supabase → Auth → URL Configuration (Site URL + Redirect URLs al dominio nuevo).
6. Montar el **buzón** (Zoho o reenvío) según lo decidido en el Paso 2.

### ⚠️ Recordatorio de seguridad
La API key de Resend que se pegó en el chat (`re_28Bp8…`) quedó **expuesta** → **ROTARLA** en el panel de Resend y crear una **key dedicada "Saskesita" (Sending access)**. Guardarla **solo** en Vercel (env) y en `.env.local` (gitignored), nunca en el chat ni en el repo.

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
2. **Dominio + correo real — ES LA TAREA DE MAÑANA.** Resend ya está integrado y probado; falta el dominio verificado para que entregue a clientes reales y para activar la confirmación de cuenta. **Pasos detallados arriba en "🚀 PARA MAÑANA".** Dominio elegido: `saskesitashop.com.mx` (Neubox). Decisión pendiente: el buzón (Zoho gratis vs reenvío Cloudflare).

### Construcción pendiente (código, menor)
3. ✅ **Detalle de pedido del cliente:** HECHO en It. 12 — página propia `/cuenta/pedidos/[numero]` (con RLS); "Ver detalle" ya apunta ahí.
6. **Al lanzar:** limpiar datos demo (productos/pedidos semilla + cuentas `qa.*`) y cargar el catálogo real. ⚠️ NO hacerlo antes: las 151 pruebas dependen de esos datos y cuentas.
4. Cosmético menor: en `/panel/pedidos` los números de los pedidos **semilla** salen con doble `#` (`##1001`) porque el dato semilla ya trae `#` (los pedidos reales `SK-#####` salen bien).
5. Detalle: la edición de producto en el panel no es 100% transaccional (MVP); el alta sí limpia si algo falla.

### ✅ Cerrado en las Iteraciones 2–4 (9-jun)
- **It. 2:** carrito + checkout + confirmación (compra de invitado), end-to-end. Botones de maqueta en pastilla rosa (#7).
- **It. 3:** panel admin + área de cuenta + puntos (ganar/canjear). Login por rol. Acceso admin por RLS (sin service_role).
- **It. 4:** stickers **die-cut** rotando por transacción (obs. #4 cerrada); **saldo a favor aplicable en el checkout** (ciclo de puntos cerrado: ganar → canjear → usar); **panel completo** (alta/edición de productos, estado/guía de envíos + bandeja, configuración, clientes, reportes). Verificado E2E (incluida creación real de producto vía RLS).
- **It. 5:** **registro inmediato** (autoconfirmación de correo, trigger; al registrarse → sesión → /cuenta, probado E2E); **Mercado Pago integrado** (Checkout Pro: preferencia + redirección + webhook que confirma vía `confirmar_pago_externo`/service_role), apagado hasta poner el token. Migraciones `0007` (auto-confirmar) y `0008` (confirmar pago externo).
- **It. 6:** **DESPLIEGUE PÚBLICO** en Vercel (plan gratuito) → **https://saskesita-shop.vercel.app**. Proyecto Vercel `pensionados-projects/saskesita-shop`, root = carpeta `saskesita/`. Variables en Vercel: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL`. Verificado: home + catálogo con datos reales.
- **It. 7:** **Imágenes de producto** (migración `0009`): el panel sube fotos a Supabase Storage (bucket `productos`, lectura pública / escritura solo admin) y la tienda las muestra en tarjetas y ficha (con respaldo al emoji). Verificado E2E (subida → guardado → visualización). Publicado en vivo.
- **It. 8–9:** **Suite de pruebas automatizadas E2E** con Playwright (`@playwright/test`) — **149 casos en verde** (hoy **151** tras Its. 11–12: tienda pública, carrito/checkout, mi cuenta, **panel admin con sesión**, banner de cookies, guardias). Matriz en `saskesita/tests/MATRIZ-DE-PRUEBAS.md`. Correr con `npm run test:e2e`. Credenciales de prueba en `saskesita/.env.test.local` (fuera del repo): `qa.cliente@saskesita.test` y `qa.admin@saskesita.test`. **Las pruebas encontraron un bug real ya corregido:** `/panel/configuracion` daba HTTP 500 (Server Component llamaba helpers de un módulo `"use client"`; movidos a `lectura-config.ts`). También se aplicó la mejora de accesibilidad (`aria-label` en ♡/👤). Todo republicado en vivo.
- **It. 10 (commits `a23f6ce`/`6281c34`):** **Auditoría de producción** (`AUDITORIA-PRODUCCION.md` en la raíz) + todo lo **no-pagos**: migración `0010` de **endurecimiento de seguridad** (cierra el listado de bucket, saca funciones-trigger de RPC, permisos al mínimo, índices en FKs, RLS optimizado con `(select auth.uid())`), **SEO/PWA** (sitemap/robots/manifest/OpenGraph/metadata por producto), **manejo de errores** (error/global-error/not-found/loading), **páginas legales** (aviso de privacidad LFPDPPP/términos/devoluciones), **ayuda** y **contacto**, **footer** cableado a páginas reales + WhatsApp desde config, **buscador funcional** (`/catalogo?q=`), **Vercel Analytics**.
- **It. 11 (commit `d22de81`):** **Correos transaccionales con Resend** — `src/lib/correo/` (cliente API *gated* por env + 3 plantillas HTML kawaii: confirmación de pedido, pago confirmado, pedido enviado), enganchados al **crear pedido / validar pago / registrar envío** (best-effort). Probado con **envío real** (modo prueba → llegó al correo de la cuenta de Resend). Sin dominio verificado, Resend solo entrega al correo dueño → por eso el Paso de mañana.
- **It. 12 (commit `e893336`):** **recuperar contraseña** (`/recuperar` → `resetPasswordForEmail` → `/restablecer` → `updateUser`, enlace en login), **detalle de pedido del cliente** (`/cuenta/pedidos/[numero]`, vía RLS propia) y **banner de cookies** (LFPDPPP, no-bloqueante con `pointer-events`, `localStorage`). Nueva prueba `cookies.publico.spec.ts`; `auth.setup` pre-acepta cookies para no interferir. **Suite total: 151 pruebas E2E en verde.**
- **It. 13 — Verificación/QA (11-jun):** revisión integral sin tocar dominio/pagos. **Build limpio** (37 rutas, TS sin errores), **151 E2E en verde**, sitio en vivo OK (home/catálogo/robots/sitemap → 200). **2 pruebas frágiles endurecidas** en `catalogo.publico.spec.ts` (ahora esperan de verdad a que cargue la imagen remota de Supabase y a que la página quede en reposo; verificadas 3× sin reintentos). **Migraciones `0007`/`0008` recuperadas al repo** (estaban aplicadas en la BD pero faltaban en `supabase/migrations/` → riesgo al reconstruir; ya quedaron versionadas). **Seguridad reverificada:** los advisors son **por diseño** (RPC público de checkout); `validar_pago`/`ajustar_inventario` se blindan con `es_admin()` y `canjear_puntos` opera solo sobre el `auth.uid()` propio → sin vulnerabilidad. Acción del usuario (toggle): activar **"Leaked Password Protection"** en Supabase Auth. **Mejora de LCP implementada**: la imagen sobre el pliegue (home Novedades / catálogo / ficha) usa `loading="eager"` + `fetchPriority="high"`, y se migró el prop `priority` **deprecado en Next 16** de la ficha. Build limpio + 151 verdes tras el cambio. Todo en el commit **`ffc2b39`** (pusheado a `main`). ⚠️ La mejora de LCP **aún no está en vivo**: el deploy es manual por CLI (`vercel --prod …`), pendiente de redesplegar cuando se quiera.
- **It. 14 — Endurecimiento de seguridad para producción (11-jun, multiagente):** se revisó la checklist de seguridad del usuario y se implementó con **3 agentes Opus en paralelo** (archivos disjuntos; validado por el coordinador: **build limpio + 151 E2E verdes**). (1) **Cabeceras de seguridad** en `next.config.ts` (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS) — commit `5f2c038`. (2) **Exigir 2FA (AAL2)**: el middleware ahora obliga al 2º factor en `/panel` cuando el admin tiene TOTP enrolado → redirige a la nueva página de reto `/verificar-2fa`; **sin MFA o ante error NO bloquea** (sin lockouts ni regresión). (3) **Captcha Cloudflare Turnstile** en login/registro/recuperar + acciones de auth, **apagado por env** (`NEXT_PUBLIC_TURNSTILE_SITE_KEY`) → no-op hasta configurarlo (pruebas intactas). (4) Guía **`AMBIENTES-Y-VARIABLES.md`** (raíz): plan de staging + variables por entorno.
  - **Estado de la checklist de seguridad:** HTTPS ✅ · gestor de contraseñas (autocomplete) ✅ · contraseñas cifradas (bcrypt) ✅ · consola sin secretos ✅ · conexión TLS front/back/BD ✅ · cabeceras ✅ · **2FA ✅ (código; falta encender MFA en Supabase)** · **captcha ✅ (código; falta cuenta Turnstile + secret en Supabase)** · backup cifrado ⏳ (Supabase Pro) · 2 ambientes ⏳ (crear 2º proyecto Supabase) · variables por entorno ✅ (documentado).
  - **Acciones SOLO del usuario (para el final):** encender MFA en Supabase Auth; crear sitio en Cloudflare Turnstile + pegar la *secret* en Supabase Auth (+ poner `NEXT_PUBLIC_TURNSTILE_SITE_KEY` en Vercel); activar **Leaked Password Protection**; **Supabase Pro** (backups cifrados) + **2º proyecto staging**; planes de pago.
- **It. 15 — SEO datos estructurados (11-jun):** JSON-LD `Product`/`Offer` (nombre, descripción, imagen, categoría, precio MXN, disponibilidad InStock/PreOrder, url) en la ficha `/producto/[slug]` para *rich results* de Google, con **escape anti-XSS** (`<`→`<`, por aviso del hook de seguridad). Verificado: el JSON-LD parsea válido en el HTML renderizado. Commit `689d0b8`. **Pendiente recomendado (NO hecho aún):** **caché/ISR del catálogo** — hoy cada visita golpea Supabase (0 caché); al escalar conviene cachear las consultas públicas (p. ej. `unstable_cache` + revalidación) para velocidad y costo. Es un *trade-off de frescura* (qué tan al instante se ve un cambio de producto/precio) → a decidir el intervalo.
- **It. 16 — Rendimiento + CSP + CI + suite estable (11-jun, multiagente):** 2 agentes Opus en paralelo + coordinador (build + 151 E2E verdes). (1) **Caché del catálogo público** (`unstable_cache`, revalidate **60s**, tags `catalogo`/`productos`/`categorias`/`config`) con un **cliente anónimo sin cookies** (`src/lib/supabase/publico.ts`) → corta golpes a Supabase; el panel usa `listarProductosAdmin` (no afectado); los cambios de admin tardan ≤60s en reflejarse en el catálogo público (a futuro: `revalidateTag` en las acciones admin para invalidar al instante). (2) **Content-Security-Policy** en `next.config.ts` (allowlist: Supabase REST/Storage/realtime, Cloudflare Turnstile, Vercel Analytics; `default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`; `'unsafe-inline'` pragmático — nonce queda para después). (3) **CI** `.github/workflows/ci.yml` (push/PR a `main` → `npm ci` + lint + `tsc` + build; las **E2E esperan a staging**). (4) **Suite E2E ahora corre contra el BUILD DE PRODUCCIÓN** (no `next dev`) → representa lo desplegado; se corrigió un **bug real de selector** (header duplicado durante la hidratación → `.first()`). Nota: con `fullyParallel` algún test puede salir 'flaky' por concurrencia y pasar al reintentar (`retries: 1`, **estándar en E2E**). Commit `92e7ddc`.
- **It. 17 — Correo rosa vivo + arreglo de CI (11-jun):** (a) **Comprobante de compra por correo**: el fondo pasó del rosa pastel `#FBEAF0` (se veía lavado/grisáceo) a un **rosa de marca claro pero saturado `#F2A6C6`** (tono **aprobado por el usuario**), con marca y pie en **tinta oscura** para contraste y metaetiquetas **`color-scheme: light`** para que los clientes con modo oscuro no inviertan/agrisen los colores; el botón queda en rosa vivo `#E484A8` y los recuadros internos (instrucciones de pago/guía) en pastel dentro de la tarjeta blanca. **Pruebas enviadas y entregadas** (Resend `status 200` a `cobbi.ccn@hotmail.com`, dueño de la cuenta — en modo prueba solo entrega ahí). (b) **CI en rojo arreglado**: ESLint lintaba `playwright-report/` (JS minificado) → 164 falsos positivos `no-this-alias`/`rules-of-hooks`; se añadieron `playwright-report`/`test-results`/`playwright/.cache`/`coverage` a `globalIgnores` de `eslint.config.mjs`, se bajó `react-hooks/set-state-in-effect` a **warning** (hidratación SSR-safe válida en `BannerCookies`/`carrito`) y se escaparon comillas (`«»`) en `formulario-producto.tsx`. **`npm run lint` = 0 errores**, `tsc` y `build` limpios. Commits hasta `2ae086f`. (Nota: `gh` no está autenticado en este equipo, así que no pude leer los logs de GitHub; reproduje los pasos del CI localmente.)
- **It. 18 — Invalidación de caché al instante + cosmético (11-jun):** cierra el cabo de la caché de It.16: las mutaciones del panel ahora **invalidan la caché al momento** con `revalidateTag(tag, "max")` (Next 16 cambió la firma a **2 argumentos**; perfil `"max"` = stale-while-revalidate): crear/editar producto, ajustar inventario y aprobar pago → tag `productos`; guardar configuración (envío/banco/contacto) → tag `config`. Así un cambio del panel se ve **al instante** en la tienda (antes hasta 60 s). Además `/panel/pedidos` ya no muestra `##` en pedidos semilla (normaliza con `replace(/^#+/,"")`, conservando "Pedido #…"). Build/tsc/lint limpios, 151 E2E verdes. Commit `a065b18`.
- **It. 19 — Lista de deseos (favoritos) + suite más estable (11-jun):** el ♡ ahora es **funcional**: favoritos en localStorage (`FavoritosProvider`, mismo patrón que el carrito), botón ♡ en cada tarjeta (`BotonFavorito`, va FUERA del `<a>`), ícono del header con contador (`IconoFavoritos`) que reemplaza el enlace muerto `href="#"`, y página **`/favoritos`** con su lista + estado vacío. `TarjetaProducto` reestructurada (botón fuera del enlace; etiqueta "Preventa" se mantiene dentro). Pruebas: nueva `favoritos.publico.spec.ts` + `navegacion` actualizada. **Estabilidad E2E**: `workers: 3` + `retries: 2` en `playwright.config.ts` (un solo servidor local de producción se saturaba con demasiada concurrencia → timeouts intermitentes que NO eran fallos reales). Build/tsc/lint limpios; **151 E2E en verde (0 fallos)**. Commit `3990ff6`.
- **It. 20 — Versionamiento y ramas seguras (11-jun):** ante el riesgo de que un cambio local tumbe producción, se montó un flujo seguro (guía completa en **`FLUJO-DE-TRABAJO.md`**): rama **`staging`** (pre-producción) además de **`main`** (producción); el CI corre en push/PR a **ambas**. **De aquí en adelante NO se commitea directo a `main`**: se trabaja en `feat/*` → PR a `staging` (Preview de Vercel) → PR `staging`→`main` (producción). Faltan **3 candados que son acción del usuario en paneles**: (1) **proteger `main`** en GitHub (PR + CI obligatorio; puedo aplicarlo por `gh` si el usuario corre `gh auth login`), (2) **conectar Vercel↔Git** con Production=`main` (sustituye el `vercel --prod` manual, que sube lo que haya en local), (3) **2º proyecto Supabase de staging** + variables por entorno (`AMBIENTES-Y-VARIABLES.md`). Commits hasta `05c15bd`.
- **It. 21 — Despliegue por Git + hook (candados 1–2) (11-jun):** **Candado 2 LISTO** — el usuario conectó Vercel↔GitHub en el panel (el `vercel git connect` por CLI falló por falta de la GitHub App). Por API corregí `rootDirectory` (estaba sin definir = raíz, lo que **habría roto el build por Git**) a **`saskesita`**; **Production Branch = `main`** confirmado. Validado: push a `staging` → **Preview READY** (build correcto desde `saskesita/`). **Ahora push/merge a `main` = deploy a Producción; ramas/PRs = Preview aislado.** Ya **no** se usa `vercel --prod` manual. **Candado 1**: la protección server-side de `main` necesita **GitHub Pro** (repo privado, ~$4/mes) → pendiente; mientras, instalé un **hook `pre-push`** (`.githooks/pre-push` + `core.hooksPath=.githooks`) que corre lint+tipos y aborta si fallan. Antes, arreglé el **CI rojo** (build sin env reventaba al prerenderizar; las lecturas públicas ahora toleran env ausente — commit `f14689b`). Env de Producción en Vercel: `NEXT_PUBLIC_SUPABASE_URL/ANON_KEY/SITE_URL` (Resend/service_role aún no → son del paso de dominio/pagos). **Este commit a `main` dispara la primera actualización de Producción por Git** (trae todas las mejoras recientes que estaban sin desplegar).
- **It. 22 — STAGING LOCAL con Docker (11-jun):** montado el stack de **Supabase local vía CLI (Docker)** → `supabase init` + `supabase start` + `supabase db reset` (migraciones `0001`–`0010` + seed). **`.env.local` ahora apunta a la Supabase LOCAL** (`http://127.0.0.1:54321`; Studio en `:54323`); la nube queda **solo para producción** (sus vars viven en Vercel; los valores cloud quedaron como comentario en `.env.local`). Creadas las **cuentas QA locales** (cliente + admin enlazado a `usuarios_admin`). Así se desarrolla/prueba 100% local **sin tocar prod**. Flujo: dev local estable → `feat/*` → PR → `staging` (Preview) → `main` (prod). **Verificado**: `npm run dev` lee la BD local (8 productos del seed). CLI Supabase **2.105.0** instalada como binario arm64 en `/opt/homebrew/bin` (brew pedía Xcode). Para arrancar el entorno local: `supabase start` (requiere Docker Desktop) y, si quieres datos limpios, `supabase db reset`. **Nota E2E**: contra el servidor local (más lento) algunas pruebas de panel/catálogo chocan con un artefacto de **streaming de React** (Suspense reveal deja una copia oculta → strict mode ve 2 elementos). Endurecí varias acotándolas a `getByRole('main')`; queda fragilidad residual (1 fallo + algún flaky) que es de **robustez de pruebas, NO de la app**. **RESUELTO** (ver It.23).
- **It. 23 — Suite E2E 100% verde en local (11-jun):** se resolvió la fragilidad de streaming con un **fixture** (`tests/fixtures.ts`) que extiende `test` y, tras cada `page.goto`, espera `networkidle` para que React termine de revelar el contenido (Suspense/`loading.tsx`) y elimine las copias ocultas. Todos los specs importan de `./fixtures`. Resultado: **153 E2E en verde, 0 fallos, 0 flaky** contra la Supabase local en Docker (config normal, workers=3) — determinista incluso bajo concurrencia. El fixture es inofensivo en la nube (`networkidle` es rápido ahí). En `staging`, commit `2a7ac0d`.
- **It. 24 — Auditoría multiagente completa + arreglos (10-jun, rama `fix/auditoria-junio`):** a petición del usuario (notó que **no se validaba el correo al registrarse** ni funcionaba **login con Google/Facebook**), se corrió una **auditoría de 5 agentes Opus en paralelo** (Auth, Tienda pública, Compra/pagos, Cuenta+Panel, Infra/Seguridad/Correo/BD) y luego **4 agentes implementadores** sobre archivos disjuntos + coordinador validando. **Hallazgo clave:** las 2 cosas que notó el usuario son **configuración, no código** — el correo se auto-confirma por el trigger `trg_auto_confirmar` (mig. 0007) + `enable_confirmations=false`, y los botones sociales están **bien cableados** pero faltan los providers OAuth en Supabase. **Arreglos de código aplicados:** (Auth) normalización+validación real de email, detección de correo duplicado (`identities` vacío), guard server en `/verificar-2fa`, y **registro ADAPTATIVO** (ramifica por `data.session`: seguro con confirmaciones on/off **sin redeploy** en el cutover) + página `/revisa-tu-correo`; (Público) **helper centralizado `enlaceWhatsApp`** (`src/lib/contacto.ts`) usado por footer/producto/contacto/devoluciones/confirmación → **no más enlaces `wa.me` muertos** al número marcador `527440000000`; escapado HTML en plantillas de correo; validación de forma del jsonb de configuración; textos "próximamente" del saldo (ya funciona) y de SPEI (no es "automática") corregidos; validación de email del checkout; (Pagos) bandeja de validación **solo transferencia manual**, migración **`0012_pago_seguro.sql`** que endurece `validar_pago` (idempotencia anti-doble-descuento, solo `transferencia_manual`, **`FOR UPDATE` anti-sobreventa**), **firma HMAC del webhook de MP**, y bloqueo de envío de preventa con saldo pendiente. **Migraciones:** `0012` aplicada a **local** (pendiente nube); **`0011_quitar_auto_confirmar.sql`** creada pero **NO aplicada** (es el *cutover* del correo: se aplica a la nube **solo después** de que el usuario configure SMTP). **Validación:** lint 0 errores, `tsc` limpio, **E2E 153 verdes** en local. **Acciones SOLO del usuario** documentadas paso a paso en **`PASOS-PARA-TI.md`** (raíz): 1) SMTP Supabase+Resend (desbloquea confirmación de correo real **y** recuperación de contraseña, hoy rota en prod), 2) OAuth Google, 3) OAuth Facebook, 4) número real de WhatsApp (panel→Configuración→Contacto), 5) Leaked Password Protection + longitud 8, 6) Supabase Pro (2FA+backups), 7) secreto webhook MP (al activar pagos).
- **It. 25 — Deploy a prod + WhatsApp real + plan de correo (10-jun):** se promovió la auditoría (It.24) a **producción** (merge `fix/auditoria-junio`→`main`, commit `8b208bf`; Vercel desplegó; **8 páginas clave verificadas HTTP 200**) y se aplicó **`0012` (pago seguro) a la nube** vía MCP (`list_migrations` confirmó historial). Se puso el **número real de WhatsApp `+52 744 337 0833`** en la config de prod (`configuracion.contacto.whatsapp`, `jsonb_set`, propagó en ~15s) → todos los botones de WhatsApp activos. Se reescribió **`PASOS-PARA-TI.md`** como **guía maestra** (config + contenido: catálogo real, datos bancarios, tarifas de envío, textos legales, captcha Turnstile, credenciales MP, limpieza de demo, Supabase Pro), con el mínimo para vender ya (1+3+4+7+12). **Decisión de correo del usuario:** 2 buzones Zoho — **`atencionclientes@`** (remitente cara al cliente + contacto público) y **`administrador@`** (interno); el remitente de la tienda pasará de `hola@` → `atencionclientes@` (Resend solo necesita el dominio, ya verificado; no hace falta buzón para enviar). **PAUSA solicitada** en el alta de Zoho → ver **🔖 RETOMAR AQUÍ** arriba para el siguiente paso exacto.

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
| Variables locales | `saskesita/.env.local` (NO se sube al repo; tiene URL + anon key + `RESEND_API_KEY` + `EMAIL_FROM` + `NEXT_PUBLIC_SITE_URL`). La `service_role` **ya no es necesaria** (acceso admin por RLS). ⚠️ Rotar la key de Resend que quedó expuesta en el chat. |
| Variables de prueba | `saskesita/.env.test.local` (gitignored): credenciales QA `qa.cliente@saskesita.test` / `qa.admin@saskesita.test` que usan las 151 pruebas E2E. |
| Auditoría de producción | `AUDITORIA-PRODUCCION.md` (raíz) — áreas evaluadas, bloqueadores, costos (~$45–65 USD/mes), orden de lanzamiento. |
| Stickers | `saskesita/public/stickers/saskesita-01…10.png` (10 stickers de la mascota, separados de las hojas de la clienta) |

## 🛠️ Comandos útiles
```bash
# Correr la app en local
cd ~/Desktop/Proyectos/saskesitashop/saskesita
npm run dev            # abre http://localhost:3000

# Compilar (verificar que todo esté bien)
npm run build

# Correr la suite de pruebas E2E (151 casos)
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
