# 📋 Pasos para ti, Amairani — guía completa para abrir la tienda

> **En 3 líneas:** Todo lo técnico de la auditoría ya quedó hecho y en producción. Lo que falta depende de **ti**: unas configuraciones en paneles (correo, login, pagos) y, sobre todo, **tu contenido** (productos, datos bancarios, textos legales). Aquí tienes el paso a paso EXACTO, en orden. No necesitas programar: solo seguir las casillas `- [ ]`. Cuando termines una sección, **avísame** para hacer mi parte.

---

## 🗺️ El mapa completo (orden recomendado)

| # | Tarea | Para qué | Prioridad |
|---|-------|----------|-----------|
| ✅ | ~~Número de WhatsApp~~ | *(ya quedó: +52 744 337 0833)* | Hecho |
| **1** | **SMTP de Supabase + Resend** | Que lleguen los correos de confirmación y recuperar contraseña | 🔴 Hazlo ya |
| **2** | **Endurecer contraseñas** | Seguridad de las cuentas (2 min) | 🟢 Rápido |
| **3** | **Cargar tu catálogo real** | Que la tienda venda TUS productos, no los de demo | 🔴 Indispensable |
| **4** | **Datos bancarios reales** | Para los pagos por transferencia | 🔴 Indispensable |
| **5** | **Revisar tarifas de envío** | Que cobres el envío correcto | 🟠 Importante |
| **6** | **Correo de contacto + buzón** | Que te puedan escribir y recibas el correo | 🟠 Importante |
| **7** | **Textos legales** | Aviso de privacidad y términos (obligatorio en México) | 🟠 Antes de abrir |
| **8** | **Login con Google** | Entrar/registrarse con Google | 🟡 Recomendado |
| **9** | **Login con Facebook** | Entrar/registrarse con Facebook | 🟡 Opcional |
| **10** | **Captcha (Turnstile)** | Evitar registros automáticos/spam | 🟡 Recomendado |
| **11** | **Mercado Pago en vivo** | Cobrar con tarjeta / OXXO / MSI | ⚪ Cuando lo actives |
| **12** | **Limpiar datos de demo** | Borrar productos/pedido de prueba | 🔴 Justo antes de abrir |
| **13** | **Supabase Pro** | 2FA del panel + respaldos automáticos | ⚪ Con presupuesto |

> **Sugerencia:** hoy la **1, 3 y 4**. Con eso ya puedes vender por transferencia. Lo demás, con calma.

---

# FASE A — Correo y seguridad

## 1) 🔴 SMTP de Supabase con Resend

**Para qué:** Que los correos de **confirmación al registrarse** y de **recuperar contraseña** lleguen de verdad (hoy NO llegan: Supabase usa un correo de prueba muy limitado). Saldrán desde `atencionclientes@saskesitashop.com.mx` (el remitente cara al cliente).

> Nota: enviar desde `atencionclientes@` **no requiere** tener el buzón creado todavía (Resend solo necesita el dominio, que ya está verificado). El buzón Zoho es para *recibir* (paso 6).

### Parte A — Crear una API key NUEVA en Resend
> ⚠️ Crea una **clave nueva**. No reutilices ninguna vieja, por seguridad.
- [ ] Entra a **https://resend.com** e inicia sesión.
- [ ] Menú izquierdo → **API Keys** → botón **Create API Key**.
- [ ] Nombre: `Supabase SMTP`. Permiso: **Full access**. → **Add**.
- [ ] **Copia la clave** (`re_...`). Solo se muestra una vez.

### Parte B — Pegar los datos SMTP en Supabase
- [ ] Entra a **https://supabase.com/dashboard** → proyecto **Saskesita-shop**.
- [ ] Menú → **Authentication** → **Emails** → pestaña **SMTP Settings**.
- [ ] Activa **Enable Custom SMTP** y llena:

| Campo | Valor |
|-------|-------|
| **Sender email** | `atencionclientes@saskesitashop.com.mx` |
| **Sender name** | `Saskesita` |
| **Host** | `smtp.resend.com` |
| **Port** | `465` |
| **Username** | `resend` |
| **Password** | *(la clave `re_...` de la Parte A)* |

- [ ] **Save**.

### Parte C — Activar la confirmación de correo
- [ ] **Authentication** → **Sign In / Providers** → **Email** → activa **Confirm email** → **Save**.

### Parte D — URLs del sitio
- [ ] **Authentication** → **URL Configuration**.
- [ ] **Site URL**: `https://saskesitashop.com.mx`
- [ ] **Redirect URLs** → **Add URL**: `https://saskesitashop.com.mx/**`
- [ ] **Save**.

> **✅ Avísame al terminar** y aplico la migración `0011` (quita el auto-confirmado) para que la confirmación sea real.

---

## 2) 🟢 Endurecer contraseñas (2 min)

**Para qué:** Evitar contraseñas débiles o ya filtradas en internet.
- [ ] Supabase → **Authentication** → **Sign In / Providers** → sección **Password** (o **Auth Settings**).
- [ ] Activa **Leaked password protection** (base "HaveIBeenPwned").
- [ ] **Minimum password length**: `8`.
- [ ] **Save**.

> **✅ Avísame** (es informativo, para registrar que ya está activo).

---

# FASE B — Tu tienda (contenido)

## 3) 🔴 Cargar tu catálogo real

**Para qué:** Hoy la tienda muestra **8 productos de demo**. Necesitas tus productos reales.
- [ ] Entra a **https://saskesitashop.com.mx/panel/productos** (inicia sesión como administradora).
- [ ] Botón **Nuevo producto**. Por cada producto llena: **nombre**, **categoría**, **precio**, **stock**, **fotos** (puedes subir varias) y, si aplica, marca **preventa** con su **anticipo** (30/50/100%).
- [ ] Si tiene variantes (color, talla…), agrégalas con su propio stock.
- [ ] Guarda. Repite por cada producto.
- [ ] (Los productos de demo los borramos juntos en el paso **12**, antes de abrir.)

> **Consejo:** ten listas las **fotos** (cuadradas se ven mejor) y los **precios** antes de empezar; así lo haces de corrido.

---

## 4) 🔴 Datos bancarios reales

**Para qué:** Cuando una clienta elige **transferencia**, la tienda le muestra estos datos para pagarte.
- [ ] Panel → **https://saskesitashop.com.mx/panel/configuracion** → tarjeta **Datos bancarios**.
- [ ] Llena **Banco**, **Titular de la cuenta** y **CLABE interbancaria** (18 dígitos) con tus datos reales.
- [ ] **Guardar cambios** (debe salir ✓ Guardado).

---

## 5) 🟠 Revisar tarifas de envío

**Para qué:** Que el envío que cobras sea el correcto.
- [ ] Panel → **Configuración** → tarjeta **Tarifas de envío**: revisa Estafeta / FedEx / Correos (hoy $250 / $300 / $100).
- [ ] Tarjeta **Envío gratis**: revisa el monto desde el que el envío es gratis (hoy $5,000).
- [ ] Ajusta a tu realidad y **Guardar**.

---

## 6) 🟠 Correo de contacto + buzón para recibir

**Tus 2 buzones (Zoho):** `atencionclientes@saskesitashop.com.mx` (cara al cliente) y `administrador@saskesitashop.com.mx` (interno).

**6a — El correo que se MUESTRA en la tienda (rápido):**
- [ ] Panel → **Configuración** → tarjeta **Contacto** → campo **Email**: cámbialo a `atencionclientes@saskesitashop.com.mx` (hoy dice `hola@saskesita.shop`, que no es tu dominio). *(O dime y lo cambio yo.)*
- [ ] **Guardar**.

**6b — Poder RECIBIR correo en esos buzones (Zoho):**
Crear los 2 buzones en **Zoho Mail** (plan gratis) y **tocar el DNS en Neubox** con cuidado para no romper el correo de envío que ya funciona (Resend usa el subdominio `send.`; Zoho usa el dominio principal, no chocan).
- [ ] **Avísame y lo hacemos juntos en vivo** (te voy dictando los registros MX/TXT/DKIM exactos, paso a paso). Es el único que conviene hacer acompañada.

---

## 7) 🟠 Textos legales

**Para qué:** En México el **Aviso de Privacidad** es obligatorio; los **Términos** y la **política de devoluciones** te protegen.
- [ ] Panel → **Configuración** → tarjeta **Textos legales**: revisa **Aviso de privacidad**, **Términos** y **Política de preventa**. Hoy son **borradores**.
- [ ] **Recomendado:** que un abogado les dé una revisión rápida antes de abrir.
- [ ] **Guardar** cuando estén listos.

---

# FASE C — Inicios de sesión (opcional pero recomendado)

## 8) 🟡 Login con Google

### Parte A — Google Cloud Console
- [ ] Entra a **https://console.cloud.google.com**.
- [ ] Selector de proyectos (arriba) → **Proyecto nuevo** → nombre `Saskesita` → créalo y selecciónalo.
- [ ] Buscador → **"Pantalla de consentimiento de OAuth"**:
  - [ ] Tipo **External (Externo)** → **Crear**.
  - [ ] **Nombre de la app** = `Saskesita`, **correo de asistencia** y **contacto del desarrollador** = tu correo. Guarda y continúa hasta el final.
- [ ] Buscador → **"Credenciales"** → **+ Crear credenciales** → **ID de cliente de OAuth**:
  - [ ] **Tipo**: **Aplicación web**.
  - [ ] **Orígenes autorizados de JavaScript** → agrega: `https://saskesitashop.com.mx`
  - [ ] **URI de redireccionamiento autorizados** → agrega EXACTO:
    `https://hnhregqfoosabkworvgt.supabase.co/auth/v1/callback`
  - [ ] **Crear**. Copia **Client ID** y **Client Secret**.

### Parte B — Supabase
- [ ] **Authentication** → **Sign In / Providers** → **Google** → **Enable**.
- [ ] Pega **Client ID** y **Client Secret** → **Save**.

> **✅ Avísame** y verifico que el botón "Continuar con Google" funcione.

---

## 9) 🟡 Login con Facebook

### Parte A — Facebook Developers
- [ ] Entra a **https://developers.facebook.com** → **Mis apps** → **Crear app**.
- [ ] Caso de uso **Otro** → tipo **Consumer / Ninguno** → nombre `Saskesita` → crea.
- [ ] Agrega el producto **Facebook Login** → **Configurar**.
- [ ] **Facebook Login** → **Configuración (Settings)** → **Valid OAuth Redirect URIs** pega EXACTO:
  `https://hnhregqfoosabkworvgt.supabase.co/auth/v1/callback` → **Save changes**.
- [ ] **Configuración** → **Básica**: copia **App ID** y **App Secret** (botón **Mostrar**).

### Parte B — Supabase
- [ ] **Authentication** → **Sign In / Providers** → **Facebook** → **Enable**.
- [ ] Pega **App ID** y **App Secret** → **Save**.

> ⚠️ Pon tu app de Facebook en modo **"Live" (En vivo)** (interruptor arriba, junto al nombre); si no, solo tú podrás entrar.
> **✅ Avísame** y verifico el botón "Continuar con Facebook".

---

## 10) 🟡 Captcha (Cloudflare Turnstile)

**Para qué:** Frenar registros automáticos y spam en los formularios.
- [ ] Entra a **https://dash.cloudflare.com** (crea cuenta gratis si no tienes) → sección **Turnstile** → **Add site**.
- [ ] **Domain**: `saskesitashop.com.mx`. Widget mode: **Managed**. → Crear.
- [ ] Copia el **Site Key** y el **Secret Key**.
- [ ] **El Site Key va en Vercel:** **https://vercel.com** → proyecto Saskesita → **Settings** → **Environment Variables** → **Add New**:
  - Name: `NEXT_PUBLIC_TURNSTILE_SITE_KEY` · Value: *(el Site Key)* · Environments: **Production**. → **Save**.
- [ ] **El Secret Key va en Supabase:** **Authentication** → **Attack Protection** (o **Settings** → **Captcha**) → activa **Enable Captcha protection**, provider **Turnstile**, pega el **Secret Key** → **Save**.
- [ ] En Vercel → **Deployments** → último → menú **⋯** → **Redeploy** (para que tome la variable).

> **✅ Avísame** y verifico que el captcha aparezca y valide.

---

# FASE D — Pagos con tarjeta (Mercado Pago)

## 11) ⚪ Activar Mercado Pago en vivo

**Para qué:** Cobrar con **tarjeta, MSI y OXXO**. *(La transferencia y el contra entrega ya funcionan sin esto.)*

### Parte A — Credenciales de producción
- [ ] Entra a **https://www.mercadopago.com.mx/developers** → tu aplicación (o créala).
- [ ] En **Credenciales de producción** copia el **Access Token** y la **Public Key**.

### Parte B — Pegarlas en Vercel
- [ ] Vercel → proyecto → **Settings** → **Environment Variables** → **Add New** (una por una, Environments = **Production**):

| Name | Value |
|------|-------|
| `MERCADOPAGO_ACCESS_TOKEN` | *(tu Access Token de producción)* |
| `NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY` | *(tu Public Key)* |
| `MERCADOPAGO_WEBHOOK_SECRET` | *(ver Parte C)* |

### Parte C — Webhook (avisos de pago)
- [ ] En Mercado Pago (Developers) → tu app → **Webhooks / Notificaciones** → agrega la URL:
  `https://saskesitashop.com.mx/api/mercadopago/webhook`
- [ ] Copia la **Clave secreta** del webhook → pégala en Vercel como `MERCADOPAGO_WEBHOOK_SECRET`.
- [ ] Vercel → **Deployments** → último → **⋯** → **Redeploy**.

> **✅ Avísame** y hacemos una **compra de prueba** de punta a punta para confirmar que el pago y el aviso lleguen bien.

---

# FASE E — Antes de abrir al público

## 12) 🔴 Limpiar los datos de demo
- [ ] Panel → **Productos**: borra o desactiva los productos de demo que no sean tuyos.
- [ ] (El pedido de prueba `SK-01008` y cualquier dato semilla los limpio yo cuando me digas que ya cargaste tu catálogo real.)

> **✅ Avísame** cuando tu catálogo esté listo y dejo la base limpia para abrir.

---

## 13) ⚪ Supabase Pro (opcional, con presupuesto)
**Desbloquea:** **2FA real** para tu panel (app tipo Google Authenticator) + **respaldos automáticos** (recuperar la base a un momento exacto).
- [ ] Supabase → **Settings** → **Billing** → **Plan** → **Pro**.

> **✅ Avísame** y habilito el 2FA del panel y los respaldos.

---

## 📞 Cómo trabajamos
Cada vez que termines una sección, dime algo como: *"Ya hice el paso 1 (SMTP)"*. Yo hago de inmediato la parte de código/configuración que dependa de eso (por ejemplo, el cutover de confirmación de correo). **Tú haces los clics; yo el resto.** 💖

### Resumen mínimo para empezar a vender YA (por transferencia)
**1 (SMTP)** + **3 (catálogo)** + **4 (datos bancarios)** + **7 (legales)** + **12 (limpiar demo)**. Con eso abres. Tarjeta (Mercado Pago) y login social los agregas después.
