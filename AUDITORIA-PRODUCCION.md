# Saskesita — Auditoría de preparación para producción
_Revisión técnica del 9 de junio de 2026. Basada en inspección real: advisors de Supabase, escaneo del código y estado de la base de datos._

## Veredicto ejecutivo
Saskesita es un **MVP funcional avanzado y bien construido** (arquitectura limpia, seguridad por RLS, 149 pruebas E2E en verde, desplegado en Vercel). En una escala de "idea → producto en producción", está aproximadamente en **70–75%**.

Lo que funciona es sólido. Lo que falta para ser **productiva de verdad** se agrupa en 5 frentes: **(1) contenido y operación reales** (productos, legales, correos), **(2) pagos en vivo**, **(3) endurecimiento de seguridad/infra**, **(4) SEO y manejo de errores**, y **(5) plan de soporte/respaldos**. Casi todo es alcanzable en días, no semanas.

---

## ✅ Implementado tras la auditoría (sesión 9-jun, todo lo no-pagos)
Ya hecho, verificado y en vivo (`https://saskesita-shop.vercel.app`):
- **Endurecimiento de seguridad/rendimiento** (migración `0010`): cerrado el listado del bucket; funciones-trigger fuera de la API; permisos de funciones al mínimo; índices en 5 FKs; RLS optimizado.
- **Manejo de errores**: `error.tsx`, `global-error.tsx`, `not-found.tsx`, `loading.tsx`.
- **SEO/PWA**: `sitemap.xml` (dinámico con productos/categorías), `robots.txt`, `manifest`, OpenGraph (imagen de marca + metadata por producto).
- **Páginas legales** (aviso de privacidad LFPDPPP, términos, devoluciones), **ayuda** (cómo comprar/envíos/FAQ) y **contacto**; **footer cableado** a páginas reales + WhatsApp desde la config.
- **Buscador del header funcional** (`/catalogo?q=`) y **WhatsApp real** (desde la config, sin el número de marcador).
- **Vercel Analytics**.
- **Correos transaccionales (Resend)**: confirmación de pedido, pago confirmado y pedido enviado, enganchados en los flujos. **Código completo y plantillas verificadas** (envío real probado en modo prueba), gated por env. Para que entreguen a clientes faltan: `RESEND_API_KEY` + `EMAIL_FROM` (en Vercel) y un **dominio verificado** en Resend.
- **Recuperar contraseña** (UI + flujo `/recuperar`→correo→`/restablecer`; entrega depende del SMTP/dominio), **detalle de pedido del cliente** (`/cuenta/pedidos/[numero]`), y **banner de cookies** (LFPDPPP, no-bloqueante).

**Estado de pruebas tras todo esto: 151 E2E en verde.** Lo que queda de código es esencialmente **PAGOS** (deferido), la **limpieza de demo + carga real** (al lanzar) y **Sentry** (necesita tu DSN).

Los puntos legales requieren que un **abogado revise** los textos (hoy son plantillas LFPDPPP). El resto de la lista de abajo sigue vigente — **pagos quedaron deliberadamente para el final**.

---

## Evaluación por área

### 1) Arquitectura y código — 8.5/10 ✅
- Next.js 16 + React 19 + TypeScript estricto (sin `any`), Tailwind v4, Supabase. Capas separadas (datos / acciones / componentes). Server Components + Server Actions bien usados.
- Código limpio: **0 `console.log`/`TODO`** reales en el código.
- ⚠️ Sin manejo de errores de UI: faltan `error.tsx`, `global-error.tsx`, `not-found.tsx`, `loading.tsx`. Hoy un error de runtime muestra la pantalla genérica de Next (mala experiencia). *(El bug de `/panel/configuracion` que detectaron las pruebas demostró exactamente este riesgo.)*

### 2) Base de datos y seguridad — 7.5/10 🟡
- Modelo RLS correcto: el cliente solo ve lo suyo; el admin por `es_admin()`; el invitado compra por funciones `SECURITY DEFINER` validadas en servidor. **Sin exponer `service_role`.**
- **Advisors de seguridad (a resolver antes de producción):**
  - 🔴 **Protección de contraseñas filtradas DESACTIVADA** (HaveIBeenPwned). Activar en Supabase Auth.
  - 🟠 **Bucket `productos` permite *listar* todos los archivos** (no solo leer por URL). Restringir la política de SELECT.
  - 🟠 **Funciones-trigger expuestas como API** (`auto_confirmar_email`, `crear_cliente_para_usuario`): no deberían ser llamables por RPC. Revocar `EXECUTE` a anon/authenticated. *(Las funciones de negocio sí deben ser llamables, pero validan permisos por dentro.)*
- **Advisors de rendimiento (para escalar):**
  - 5 llaves foráneas **sin índice** (movimientos_puntos, movimientos_inventario, saldos_a_favor, membresias).
  - 3 políticas RLS usan `auth.uid()` sin envolver en `(select auth.uid())` → se re-evalúa por fila (cuenta_puntos, movimientos_puntos, saldos_a_favor).
  - Políticas permisivas múltiples por tabla (admin + cliente) → aceptable en MVP, optimizable.
- ⚠️ **Datos demo en producción:** 11 productos y 7 pedidos de prueba, + cuenta `qa.admin@saskesita.test` que es **admin real en el sitio público**. Limpiar antes de lanzar.

### 3) Autenticación y cuentas — 6.5/10 🟡
- Correo/contraseña funcional; RBAC (administradora/auxiliar/almacén) con RLS; estructura de 2FA.
- 🔴 **Correo autoconfirmado** (sin verificación real) — decisión de MVP, pero en producción cualquiera puede registrarse con un correo que no es suyo. Requiere dominio + Resend para confirmación real.
- ⚠️ **Login social (Google/Facebook):** botones presentes pero **proveedores NO configurados** → no funcionan.
- ⚠️ Sin flujo de **recuperación de contraseña** (olvidé mi contraseña) en la UI.
- ⚠️ 2FA: hay pantalla, conviene verificar que el flujo TOTP esté 100% operativo.

### 4) Pagos — 5/10 🟠
- Lógica de pedido robusta (precios/stock/tarifas/anticipos validados en servidor). Transferencia manual y contra entrega funcionan a nivel de flujo.
- 🔴 **Mercado Pago integrado pero NUNCA probado en vivo** (falta tu token sandbox + producción). Sin esto, no hay cobro automático con tarjeta/MSI/OXXO.
- ⚠️ **Sin comprobante de pago real:** el cliente no sube su comprobante de transferencia (la maqueta lo contemplaba; en la app se le pide enviarlo por WhatsApp). Falta la subida a Storage + bandeja real.
- ⚠️ El inventario se descuenta al **validar el pago** (correcto), pero no hay reserva temporal → riesgo teórico de sobreventa con muchos pedidos concurrentes sin pagar.

### 5) Correos y notificaciones — 3/10 🔴
- 🔴 **NO se envía ningún correo transaccional.** El requisito "avisos automáticos por correo (pedido/pago/envío)" **no está implementado**. Resend no está conectado. Hoy el cliente no recibe confirmación de su compra por correo.
- WhatsApp: es manual y con **número de teléfono de marcador (`527440000000`)** hardcodeado. Falta poner el número real y los mensajes prellenados.

### 6) Frontend / UX — 8/10 ✅
- Diseño kawaii coherente y pulido, responsive, con imágenes reales de producto, stickers, y micro-interacciones. Carrito persistente. Buena experiencia de compra.
- ⚠️ **El buscador del header no funciona** (no hay búsqueda implementada).
- ⚠️ **Lista de deseos (♡) no funciona** (ícono decorativo).
- ⚠️ No hay **detalle de pedido propio** para el cliente con sesión ("Ver detalle" lleva a la confirmación).
- ⚠️ Sin banner de **cookies/privacidad**.

### 7) SEO y marketing — 2/10 🔴
- 🔴 **Faltan todos los archivos de SEO:** `sitemap.ts`, `robots.ts`, `opengraph-image` (imagen al compartir en redes), `manifest.ts` (PWA). Para un e-commerce que quiere ser encontrado en Google, esto es crítico.
- ⚠️ Metadata por página incompleta (títulos/descripciones dinámicos por producto, datos estructurados Product/Offer para Google Shopping).
- Sin analítica (Google Analytics / Vercel Analytics) ni píxeles de Meta para campañas.

### 8) Rendimiento — 7.5/10 ✅
- Next 16 + Vercel CDN + `next/image` (optimización automática). App ligera.
- ⚠️ Índices de BD faltantes (ver área 2) — sin impacto hoy, importa al crecer.
- ⚠️ Sin caché explícita de catálogo (cada visita golpea Supabase); con tráfico conviene revalidación/ISR.

### 9) Legal y cumplimiento (México) — 2/10 🔴
- 🔴 **Aviso de Privacidad y Términos y Condiciones = "Pendiente."** En México el **Aviso de Privacidad es obligatorio por ley (LFPDPPP)** para una tienda que recopila datos personales. **Bloqueante legal.**
- 🔴 **No existen las páginas** `/legal`, `/apoyo`/ayuda, `/contacto`, FAQ, devoluciones: **todos los enlaces del footer apuntan a `#`** (muertos).
- ⚠️ Sin política de devoluciones publicada, sin datos fiscales del negocio (aunque se decidió "sin CFDI" por ahora).

### 10) Infraestructura y DevOps — 6.5/10 🟡
- Vercel (Hobby, gratis) + Supabase (Free) + GitHub. Despliegue por CLI funcionando.
- 🔴 **Sin dominio propio** (`saskesita-shop.vercel.app`). Necesario para marca, correos y confianza.
- 🔴 **Supabase Free se PAUSA tras ~7 días de inactividad** y **no incluye respaldos automáticos**. Para producción se necesita **plan Pro (~$25 USD/mes)**: always-on, backups diarios, point-in-time recovery.
- ⚠️ Vercel Hobby prohíbe uso **comercial**; para vender se requiere **plan Pro (~$20 USD/mes)**.
- ⚠️ Sin auto-deploy (hoy publico por CLI). Conectar GitHub→Vercel para deploy automático.
- ⚠️ Sin entorno de **staging** separado (las pruebas tocan la BD de producción).

### 11) Observabilidad / operación — 3/10 🔴
- 🔴 Sin **monitoreo de errores** (Sentry o similar): si algo falla en producción, nadie se entera.
- Sin alertas, sin logs centralizados, sin uptime monitoring, sin dashboard de salud.

### 12) Pruebas / calidad — 8.5/10 ✅
- **149 pruebas E2E (Playwright)** cubriendo tienda, cuenta, panel y seguridad; ya **detectaron y se corrigió un bug real**. Excelente base.
- ⚠️ Faltan pruebas de **flujos de mutación** (crear pedido real, validar pago, etc.) contra una BD de staging; y no hay CI (correrlas automáticamente en cada push).

---

## ✅ Lista priorizada para volverla productiva

### 🔴 BLOQUEANTES (no se puede lanzar sin esto)
1. **Aviso de Privacidad + Términos y Condiciones** reales (obligatorio por ley en MX) y publicarlos en páginas `/legal/*`. *(Yo armo las páginas; tú/abogado aportan el texto, o uso plantillas LFPDPPP.)*
2. **Páginas faltantes del footer**: cómo comprar, envíos y pagos, FAQ, contacto, devoluciones (hoy enlaces muertos).
3. **Dominio propio** (ej. `saskesita.shop`, ~$200–400 MXN/año) + apuntarlo a Vercel.
4. **Planes de pago de los servicios**: Vercel Pro (~$20 USD/mes, uso comercial) y Supabase Pro (~$25 USD/mes, always-on + backups).
5. **Correo transaccional real** (Resend + dominio): confirmación de pedido, pago y envío. Hoy el cliente no recibe nada.
6. **Mercado Pago en vivo**: credenciales sandbox → pruebas → credenciales de producción.
7. **Limpiar la base**: borrar productos/pedidos demo y la cuenta `qa.admin` de producción; cargar **productos reales con fotos y precios**.
8. **Manejo de errores**: `error.tsx`, `global-error.tsx`, `not-found.tsx` (que un fallo no tumbe la experiencia).
9. **Endurecimiento de seguridad** (migración rápida): activar protección de contraseñas filtradas, cerrar el listado del bucket, revocar `EXECUTE` de las funciones-trigger.

### 🟠 IMPORTANTES (lanzar con esto o muy poco después)
10. **SEO**: `sitemap.ts`, `robots.ts`, `opengraph-image`, metadata dinámica por producto + datos estructurados.
11. **Recuperación de contraseña** (olvidé mi contraseña) en la UI.
12. **Confirmación de correo real** (deja de autoconfirmar una vez haya dominio+Resend).
13. **Subida de comprobante de transferencia** por el cliente + bandeja en el panel.
14. **Monitoreo de errores** (Sentry, gratis para empezar) + **analítica** (Vercel Analytics / GA).
15. **Buscador funcional** del header.
16. **Número de WhatsApp real** + mensajes prellenados (quitar el `527440000000`).
17. **Índices y ajustes de RLS** que marcaron los advisors (rendimiento al crecer).
18. **Auto-deploy** GitHub→Vercel + **entorno de staging** (BD de pruebas separada).

### 🟢 DESEABLES (mejoran, no bloquean)
19. Login social (Google/Facebook) configurado.
20. Lista de deseos (♡) funcional.
21. Detalle de pedido propio para el cliente.
22. PWA / instalable, banner de cookies.
23. CI (correr las 149 pruebas en cada push), pruebas de mutación contra staging.
24. Cupones/promociones (tablas ya preparadas), reseñas de producto, recordatorios de saldo de preventa.

---

## 💵 Costo mensual estimado para producción
| Servicio | Plan | Costo aprox. |
|---|---|---|
| Vercel | Pro (uso comercial) | ~$20 USD/mes |
| Supabase | Pro (always-on + backups) | ~$25 USD/mes |
| Resend | Free (3k correos/mes) → Pro si crece | $0 → ~$20 |
| Dominio | anual | ~$15 USD/año |
| Mercado Pago | comisión por venta | ~3.5% + IVA por transacción |
| Sentry / Analítica | Free para empezar | $0 |
| **Total fijo** | | **~$45–65 USD/mes** + comisiones de venta |

---

## 🚀 Orden sugerido de lanzamiento (ruta crítica)
1. Comprar **dominio** + activar **Vercel Pro** y **Supabase Pro**.
2. Conectar **dominio** a Vercel y a Supabase (Site URL / Redirect URLs).
3. **Resend** + correos transaccionales + confirmación de correo real.
4. **Mercado Pago** sandbox → producción.
5. **Contenido**: legales, páginas del footer, productos reales con fotos.
6. **Endurecimiento**: migración de seguridad, manejo de errores, SEO.
7. **Limpieza** de datos demo + monitoreo (Sentry/Analytics).
8. **Pruebas finales** (las 149 + smoke manual) y ¡a vender!

> Muchos de los puntos de código (manejo de errores, SEO, páginas del footer, migración de seguridad, índices, limpieza de demo) **los puedo implementar yo** de inmediato. Los que dependen de ti son: dominio, planes de pago, credenciales de Mercado Pago/Resend, y el texto legal definitivo.
