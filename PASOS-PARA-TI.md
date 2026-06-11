# 📋 Pasos para ti, Amairani

> **Resumen en 3 líneas.** Casi todo lo dejó listo Claude en el código; faltan unas configuraciones que **solo tú puedes hacer** desde paneles externos (Supabase, Resend, Google, Facebook, Mercado Pago). Aquí tienes el paso a paso EXACTO, con dónde hacer clic y qué pegar. No necesitas saber programar: solo seguir las casillas `- [ ]` en orden. Cuando termines cada sección, **avísale a Claude** para que él haga su parte.

---

## ✅ ¿Qué hacer primero? (orden recomendado)

| Orden | Tarea | Qué desbloquea | ¿Urgente? |
|------|-------|----------------|-----------|
| 1 | **SMTP de Supabase con Resend** | Que los correos de confirmación y de "recuperar contraseña" SÍ lleguen a tus clientas | 🔴 Sí, lo más importante |
| 2 | **Login con Google** | Que la gente entre/se registre con su cuenta de Google | 🟠 Recomendado |
| 3 | **Login con Facebook** | Que la gente entre/se registre con Facebook | 🟡 Opcional |
| 4 | **Número real de WhatsApp** | Que TODOS los botones de WhatsApp funcionen | 🟠 Rápido e importante |
| 5 | **Endurecer contraseñas** | Más seguridad en las cuentas | 🟢 Rápido (2 min) |
| 6 | **Supabase Pro** | 2FA real para tu panel + respaldos automáticos | ⚪ Cuando haya presupuesto |
| 7 | **Secreto del webhook de Mercado Pago** | Pagos automáticos seguros | ⚪ Solo al activar pagos reales |

> Consejo: haz la **1** y la **4** hoy. Las demás puedes hacerlas con calma.

---

## 1) 🔴 SMTP de Supabase con Resend (PRIORIDAD 1)

**Qué desbloquea:** Que los correos de **confirmación al registrarse** y de **recuperación de contraseña** lleguen de verdad a tus clientas. Hoy NO están llegando, porque Supabase usa su correo de prueba (muy limitado). Al conectar Resend (que ya tienes funcionando), los correos saldrán desde `hola@saskesitashop.com.mx`.

### Parte A — Crear una API key NUEVA en Resend

> ⚠️ Importante: crea una **clave nueva**. No reutilices ninguna que ya hayas pegado en un chat o que esté en otro lado, por seguridad.

- [ ] Entra a **https://resend.com** e inicia sesión.
- [ ] En el menú de la izquierda, haz clic en **API Keys**.
- [ ] Haz clic en el botón **Create API Key** (arriba a la derecha).
- [ ] Ponle de nombre: `Supabase SMTP` (para que la reconozcas después).
- [ ] En permisos, deja **Full access** (o "Sending access" si te lo permite).
- [ ] Haz clic en **Add** / **Create**.
- [ ] **Copia la clave** que aparece (empieza con `re_...`). Solo se muestra una vez: guárdala en un lugar seguro.

### Parte B — Pegar los datos SMTP en Supabase

- [ ] Entra a **https://supabase.com/dashboard** e inicia sesión.
- [ ] Selecciona el proyecto **Saskesita-shop**.
- [ ] En el menú de la izquierda ve a: **Authentication** → **Emails** → pestaña **SMTP Settings**.
- [ ] Activa el interruptor **Enable Custom SMTP**.
- [ ] Llena los campos EXACTAMENTE así:

| Campo | Valor a pegar |
|-------|---------------|
| **Sender email** | `hola@saskesitashop.com.mx` |
| **Sender name** | `Saskesita` |
| **Host** | `smtp.resend.com` |
| **Port** | `465` |
| **Username** | `resend` |
| **Password** | *(la clave `re_...` que copiaste en la Parte A)* |

- [ ] Haz clic en **Save** (Guardar).

### Parte C — Activar la confirmación de correo

- [ ] En el mismo Supabase, ve a: **Authentication** → **Sign In / Providers** → **Email**.
- [ ] Activa la opción **Confirm email** (que exige confirmar el correo al registrarse).
- [ ] Haz clic en **Save**.

### Parte D — Configurar las URLs del sitio

- [ ] Ve a: **Authentication** → **URL Configuration**.
- [ ] En **Site URL** pon exactamente: `https://saskesitashop.com.mx`
- [ ] En **Redirect URLs**, haz clic en **Add URL** y agrega: `https://saskesitashop.com.mx/**`
  *(Sí, los dos asteriscos `**` van al final; eso permite cualquier página de tu sitio.)*
- [ ] Haz clic en **Save**.

> **✅ Avísale a Claude cuando termines esto** para que él aplique la migración `0011` (la que quita el auto-confirmado), y así la confirmación de correo sea real para tus clientas.

---

## 2) 🟠 Login con Google

**Qué desbloquea:** Que tus clientas puedan registrarse e iniciar sesión con un clic usando su cuenta de Google (sin escribir contraseña).

### Parte A — Crear las credenciales en Google Cloud Console

- [ ] Entra a **https://console.cloud.google.com** con tu cuenta de Google.
- [ ] Arriba, en el selector de proyectos, haz clic y luego **Proyecto nuevo**. Ponle de nombre `Saskesita` y créalo. Asegúrate de tenerlo seleccionado.
- [ ] En el buscador de arriba escribe **"Pantalla de consentimiento de OAuth"** y entra.
  - [ ] Elige tipo de usuario **External (Externo)** → **Crear**.
  - [ ] Rellena los datos básicos: **Nombre de la app** = `Saskesita`, **Correo de asistencia** = tu correo, **Datos de contacto del desarrollador** = tu correo.
  - [ ] Guarda y continúa hasta el final (puedes dejar lo demás por defecto).
- [ ] En el buscador escribe **"Credenciales"** y entra.
  - [ ] Haz clic en **+ Crear credenciales** → **ID de cliente de OAuth**.
  - [ ] En **Tipo de aplicación** elige **Aplicación web**.
  - [ ] En **Orígenes autorizados de JavaScript**, haz clic en **+ Agregar URI** y pega:
    `https://saskesitashop.com.mx`
  - [ ] En **URI de redireccionamiento autorizados**, haz clic en **+ Agregar URI** y pega EXACTAMENTE:
    `https://hnhregqfoosabkworvgt.supabase.co/auth/v1/callback`
  - [ ] Haz clic en **Crear**.
- [ ] Aparecerá una ventana con **Tu ID de cliente** y **Tu secreto de cliente**. **Copia ambos** y guárdalos.

### Parte B — Pegar los datos en Supabase

- [ ] En Supabase ve a: **Authentication** → **Sign In / Providers** → **Google**.
- [ ] Activa el interruptor (**Enable**).
- [ ] Pega el **Client ID** (ID de cliente) en su campo.
- [ ] Pega el **Client Secret** (Secreto de cliente) en su campo.
- [ ] Haz clic en **Save**.

> **✅ Avísale a Claude cuando termines esto** para que verifique que el botón de "Continuar con Google" funcione en la tienda.

---

## 3) 🟡 Login con Facebook

**Qué desbloquea:** Que tus clientas puedan registrarse e iniciar sesión con su cuenta de Facebook.

### Parte A — Crear la app en Facebook Developers

- [ ] Entra a **https://developers.facebook.com** con tu cuenta de Facebook.
- [ ] Arriba a la derecha, en **Mis apps** → **Crear app**.
- [ ] Cuando pregunte el caso de uso, elige **Otro** y luego tipo **Consumer / Ninguno (None)** → **Siguiente**.
- [ ] Ponle de nombre `Saskesita`, pon tu correo y crea la app.
- [ ] Ya dentro, en el panel busca **Facebook Login** y haz clic en **Configurar** (agregar el producto).
- [ ] En el menú izquierdo, dentro de **Facebook Login** → **Configuración (Settings)**.
  - [ ] En el campo **Valid OAuth Redirect URIs** pega EXACTAMENTE:
    `https://hnhregqfoosabkworvgt.supabase.co/auth/v1/callback`
  - [ ] Guarda los cambios (**Save changes**).
- [ ] En el menú izquierdo ve a **Configuración** → **Básica**.
  - [ ] Copia el **Identificador de la app (App ID)**.
  - [ ] Haz clic en **Mostrar** junto a **Clave secreta de la app (App Secret)** y cópiala.

### Parte B — Pegar los datos en Supabase

- [ ] En Supabase ve a: **Authentication** → **Sign In / Providers** → **Facebook**.
- [ ] Activa el interruptor (**Enable**).
- [ ] Pega el **App ID** (Identificador de la app) en su campo.
- [ ] Pega el **App Secret** (Clave secreta) en su campo.
- [ ] Haz clic en **Save**.

> ⚠️ **Para que funcione con todo el público:** tu app de Facebook debe estar en modo **"Live" (En vivo)**. Lo activas con el interruptor que aparece arriba en el panel de tu app (junto al nombre). Mientras esté en "Desarrollo", solo tú podrás iniciar sesión.

> **✅ Avísale a Claude cuando termines esto** para que verifique que el botón de "Continuar con Facebook" funcione.

---

## 4) 🟠 Número real de WhatsApp

**Qué desbloquea:** Que TODOS los botones de WhatsApp de la tienda (footer, contacto, página de producto, confirmación de pedido, devoluciones) abran tu chat real. Hoy apuntan a un número de relleno (`527440000000`) que no es tuyo.

✅ **Buena noticia:** lo puedes cambiar tú misma desde tu panel, sin tocar nada de código.

- [ ] Entra a tu panel de administración: **https://saskesitashop.com.mx/panel/configuracion**
  *(inicia sesión con tu cuenta de administradora si te lo pide).*
- [ ] Busca la tarjeta llamada **"Contacto"**.
- [ ] En el campo **WhatsApp**, borra lo que haya y escribe tu número en **formato internacional**, así:
  - Empieza con **52** (México), luego tu número a 10 dígitos.
  - Ejemplo para Acapulco: `52 744 123 4567` (puedes ponerlo con o sin espacios; el sistema toma solo los números).
- [ ] Haz clic en **Guardar cambios**. Debe aparecer un **✓ Guardado**.
- [ ] Para comprobarlo: abre la tienda, baja al pie de página y haz clic en el botón de WhatsApp; debe abrir un chat hacia tu número.

> Si por alguna razón no ves la tarjeta "Contacto" o no te deja guardar, pásale tu número a Claude (en formato `52 744 XXX XXXX`) y él lo deja configurado.

> **✅ Avísale a Claude cuando termines esto** para que confirme que todos los enlaces de WhatsApp quedaron apuntando a tu número.

---

## 5) 🟢 Endurecer contraseñas en Supabase (rápido, 2 min)

**Qué desbloquea:** Más seguridad para las cuentas de tus clientas y para tu panel. Evita contraseñas débiles o ya filtradas en internet.

- [ ] En Supabase ve a: **Authentication** → **Sign In / Providers** → sección **Password** (o **Auth Settings** según la versión).
- [ ] Activa **Leaked password protection** (protección contra contraseñas filtradas; usa la base de "HaveIBeenPwned").
- [ ] En **Minimum password length** (longitud mínima) pon: `8`.
- [ ] Haz clic en **Save**.

> **✅ Avísale a Claude cuando termines esto** (es informativo, para que quede registrado que ya está activo).

---

## 6) ⚪ Supabase Pro (OPCIONAL — cuando haya presupuesto)

**Qué desbloquea:**
- **2FA real (verificación en dos pasos / TOTP)** para tu panel de administración: una capa extra de seguridad con una app tipo Google Authenticator, para que nadie entre a tu panel solo con la contraseña.
- **Respaldos automáticos PITR** ("point-in-time recovery"): poder recuperar tu base de datos a cómo estaba en un momento exacto, por si algo se borra o sale mal.

Es un **plan de pago** de Supabase (mensual). No es urgente para arrancar, pero sí muy recomendable cuando la tienda tenga movimiento constante.

- [ ] Cuando decidas, en Supabase ve a: **Settings** → **Billing** → **Plan** y elige **Pro**.

> **✅ Avísale a Claude cuando lo actives** para que él habilite el 2FA del panel y configure los respaldos.

---

## 7) ⚪ Secreto del webhook de Mercado Pago (SOLO al activar pagos reales)

**Qué desbloquea:** Que Mercado Pago pueda avisarle a tu tienda, de forma segura y verificada, cuándo un pago se aprueba. Esto **solo aplica cuando actives los pagos reales** con Mercado Pago.

### Parte A — Copiar la clave secreta en Mercado Pago

- [ ] Entra a tu panel de **Mercado Pago** (la cuenta de la tienda).
- [ ] Ve a la sección de **Webhooks / Notificaciones** de tu integración.
- [ ] Busca y **copia la "Clave secreta" (Secret Key)** del webhook.

### Parte B — Agregarla en Vercel

- [ ] Entra a **https://vercel.com** e inicia sesión.
- [ ] Abre el proyecto de Saskesita → **Settings** → **Environment Variables**.
- [ ] Haz clic en **Add New** (agregar nueva variable) y pon:

| Campo | Valor |
|-------|-------|
| **Name (Key)** | `MERCADOPAGO_WEBHOOK_SECRET` |
| **Value** | *(la clave secreta que copiaste de Mercado Pago)* |
| **Environments** | marca **Production** (y Preview si te lo permite) |

- [ ] Haz clic en **Save**.
- [ ] Después ve a la pestaña **Deployments**, abre el último despliegue, menú **⋯** → **Redeploy** (volver a desplegar) para que tome la nueva variable.

> **✅ Avísale a Claude cuando termines esto** para que verifique que los avisos de pago de Mercado Pago se reciban y validen correctamente.

---

## 📞 Recordatorio final

Cada vez que termines una sección, dile a Claude algo como:
*"Ya terminé el paso 1 (SMTP), ¿qué sigue de tu parte?"*

Así él aplica los ajustes de código que dependen de tu configuración (por ejemplo, la migración `0011` de confirmación de correo). ¡Tú haces los clics en los paneles y Claude hace el resto! 💖
