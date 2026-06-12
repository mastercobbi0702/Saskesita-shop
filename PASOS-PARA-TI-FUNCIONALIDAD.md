# 🆕 Pasos para ti, Amairani — la NUEVA funcionalidad

> **En 3 líneas:** Esta guía es **complementaria** a tu guía maestra `PASOS-PARA-TI.md` (esa sigue valiendo y NO la repetimos aquí). En este documento solo está **lo NUEVO**: encender la confirmación de correo real, "prender" funciones que ya dejé programadas (solo falta pegar llaves), poner el candado de seguridad de tu cuenta de administradora, y una lista sencilla para que **tú confirmes que todo jala** una vez que yo lo despliegue.
>
> **Tú haces los clics en los paneles; yo hago el código, las migraciones y el despliegue.** Cuando termines cada sección, **avísame** y hago mi parte enseguida. 💖

---

## 🗺️ ¿Qué incluye esta guía?

| Sección | Para qué | Quién |
|---|---|---|
| **1** | Activar la confirmación de correo **real** (que nadie use un correo ajeno) | Tú + yo |
| **2** | "Prender" funciones gratis que ya están programadas (solo pegar llaves) | Tú |
| **3** | Probar las funciones nuevas una vez desplegadas | Tú |
| **4** | Tabla "¿Quién hace qué?" (tú vs. el equipo) | — |

> 💡 **Nota:** aquí **no hay nada que cuesta dinero**. Todo lo de esta guía es desarrollo y configuración **gratuita**.

---

## 1) 🔴 Activar la confirmación de correo REAL (el "cutover")

**¿Qué pasa hoy?** Cuando alguien se registra en la tienda, su correo se da por **bueno automáticamente**, sin comprobar nada. Eso significa que **cualquiera podría registrarse usando el correo de otra persona**. No es seguro.

**¿Qué queremos?** Que al registrarse le **llegue un correo de confirmación** y tenga que abrir el enlace para activar su cuenta. Así nos aseguramos de que el correo es de verdad suyo.

> ✅ **Buena noticia:** el envío de correos (SMTP con Resend) **ya funciona**. Solo falta encender el interruptor de "confirmar correo" y que yo aplique el cambio final.

### Tus clics en Supabase

- [ ] Entra a **https://supabase.com/dashboard** → proyecto **Saskesita-shop**.
- [ ] Menú de la izquierda → **Authentication**.
- [ ] **Sign In / Providers** → abre **Email**.
- [ ] Activa el interruptor **"Confirm email"** (Confirmar correo).
- [ ] **Save** (Guardar).

### Y luego avísame

- [ ] Cuando lo tengas, **dime: "Ya activé Confirm email"**.
- [ ] Yo aplico la migración que **quita el auto-confirmado** y dejo el sistema en modo "correo real".
- [ ] Yo **hago un registro de prueba** para confirmar que llega el correo de confirmación y que el enlace funciona.

> **¿Por qué lo hacemos en 2 pasos (tú + yo)?** Si yo quitara el auto-confirmado **antes** de que tú prendas "Confirm email", nadie podría registrarse. Por eso primero lo enciendes tú, y en cuanto me avisas, yo cierro el cambio. Es coordinación, nada más. 🙂

---

## 2) 🟢 Funciones gratis que YA están programadas (solo "encender")

Todas estas funciones **ya están escritas en el código** y desplegadas. Lo único que falta es **pegar unas credenciales (llaves)** en los paneles para activarlas. No hay que programar nada.

### 2a) 🟡 Login con Google y con Facebook

**Para qué:** que tus clientas puedan entrar o registrarse con un solo clic usando su cuenta de Google o de Facebook (más cómodo = más ventas).

**Estado:** los botones **"Continuar con Google"** y **"Continuar con Facebook"** **ya existen** en la pantalla de inicio de sesión. Solo falta crear las credenciales y pegarlas.

- [ ] El **paso a paso largo y exacto** (con cada clic) ya lo tienes en **`PASOS-PARA-TI.md`**:
  - **Login con Google → paso 8** de esa guía.
  - **Login con Facebook → paso 9** de esa guía.
- [ ] Síguelos ahí y, al terminar, **avísame** para verificar que cada botón funcione.

> No repito los pasos aquí para no confundir; están completos en la guía maestra. ✅

### 2b) 🟡 Captcha anti-spam (Cloudflare Turnstile)

**Para qué:** frenar registros automáticos y spam en los formularios. Es una caja invisible/discreta que comprueba que del otro lado hay una persona, no un robot.

**Estado:** **ya está programado** en login, registro y recuperar contraseña; está **apagado** hasta que pegues las llaves.

- [ ] El **paso a paso exacto** está en **`PASOS-PARA-TI.md` → paso 10**.
- [ ] Síguelo ahí y, al terminar, **avísame** para verificar que el captcha aparezca y valide.

### 2c) 🟢 Protección de contraseñas filtradas (2 min)

**Para qué:** que nadie pueda usar una contraseña **débil** o que **ya se filtró** en alguna fuga de datos de internet. Supabase la compara contra una base pública de contraseñas comprometidas y la rechaza si es insegura.

- [ ] Supabase → proyecto **Saskesita-shop** → **Authentication**.
- [ ] Entra a la sección de **Password** (Contraseña) — está dentro de **Sign In / Providers** o en los ajustes de Auth.
- [ ] Activa **"Leaked password protection"** (Protección de contraseñas filtradas).
- [ ] Pon **Minimum password length** (longitud mínima) en **8**.
- [ ] **Save** (Guardar).

> ✅ **Avísame** cuando esté (es solo para dejar registrado que ya quedó activo).

### 2d) 🟢 Verificación en dos pasos (2FA) de TU cuenta de administradora

**Para qué:** poner un **segundo candado** a tu panel de administradora. Aunque alguien adivinara tu contraseña, **no podría entrar** sin un código que cambia cada minuto en tu teléfono. Es la protección más importante para tu cuenta, porque desde el panel se manejan pedidos, pagos e inventario.

**Cómo funciona:** usas una app gratuita en tu celular tipo **Google Authenticator** (o Authy / Microsoft Authenticator). La app te muestra un código de 6 dígitos que cambia solo. Al entrar al panel, además de tu contraseña, escribes ese código.

- [ ] Instala en tu celular **Google Authenticator** (o Authy / Microsoft Authenticator) desde la tienda de apps.
- [ ] Inicia sesión en la tienda como administradora y entra a esta página:
  **https://saskesitashop.com.mx/panel/seguridad/2fa**
- [ ] Sigue las instrucciones en pantalla: te aparecerá un **código QR** → ábrelo/escanéalo con la app del celular.
- [ ] La app te dará un **código de 6 dígitos** → escríbelo en la página para confirmar y **activar**.
- [ ] Guarda en un lugar seguro los **códigos de respaldo** si la página te los muestra (te sirven si pierdes el teléfono).

> ✅ **Avísame** cuando lo actives y verifico que el segundo paso te lo pida bien al entrar al panel.
> ⚠️ **Importante:** no borres la app ni cambies de teléfono sin desactivar antes el 2FA, o podrías quedarte fuera. Si te pasa, avísame y te ayudo a recuperar el acceso.

---

## 3) ✅ Cómo PROBAR las funciones nuevas (cuando ya estén desplegadas)

Esta es tu **lista de verificación** para confirmar, con tus propios ojos, que todo lo nuevo funciona. Yo te aviso cuando esté desplegado; tú haces estas pruebas con calma (puedes usar un producto y un pedido de prueba).

### 3a) Probar una **preventa** de punta a punta 🎌

Es el flujo estrella nuevo. La idea: una clienta **aparta** con un anticipo, cuando el producto **llega** tú lo marcas, y ella **liquida** el resto.

- [ ] **Apartar con anticipo:** entra a la tienda como clienta de prueba, elige un producto marcado como **preventa** y haz el pedido pagando solo el **anticipo** (30/50/100% según lo configuraste).
- [ ] **Validar el anticipo:** en tu panel → **Validación de pagos** (https://saskesitashop.com.mx/panel/validacion-pagos), aprueba ese primer pago del anticipo.
- [ ] **Marcar "llegó":** cuando el producto esté disponible, en el panel marca la preventa como **llegada/lista para liquidar**.
- [ ] **Liquidar el saldo:** vuelve como clienta a **Mi cuenta → Mis preventas** (https://saskesitashop.com.mx/cuenta/preventas) y **paga el saldo restante subiendo el comprobante** de la transferencia.
- [ ] **Validar el pago final:** en el panel → **Validación de pagos**, aprueba ese segundo pago. La preventa debe quedar como **liquidada/pagada por completo**.

> Si en algún punto algo no se ve o no avanza, **mándame captura** y lo reviso.

### 3b) Probar un **comprobante de transferencia** en un pedido normal 🧾

- [ ] Haz un pedido normal (no preventa) eligiendo **transferencia**.
- [ ] En el pedido, **sube la foto/archivo del comprobante** de la transferencia.
- [ ] En tu panel → **Validación de pagos**, confirma que **ves el comprobante** y que puedes **aprobar o rechazar** el pago.

### 3c) Probar **cancelar un pedido** ❌

- [ ] Toma un pedido de prueba y **cancélalo** (desde el panel o desde la cuenta de la clienta, según donde aparezca la opción).
- [ ] Confirma que el pedido cambia a estado **cancelado** y que **ya no aparece como pendiente** de pago/envío.

> ✅ **Avísame** cuando termines estas pruebas. Si algo no cuadró, lo corrijo de inmediato.

---

## 4) 🤝 ¿Quién hace qué?

Para que quede clarísimo qué te toca a **ti** (clics en paneles, lo único que yo no puedo hacer por ti) y qué me toca a **mí / al equipo** (todo lo técnico):

| Tarea | 👩 Tú (clics en paneles) | 👨‍💻 Equipo (código / migraciones / despliegue) |
|---|:---:|:---:|
| Activar **"Confirm email"** en Supabase | ✅ | |
| Quitar el auto-confirmado + probar registro real | | ✅ |
| Credenciales de **Google / Facebook** (paneles) | ✅ | |
| Verificar que los botones sociales funcionen | | ✅ |
| Llaves del **Captcha (Turnstile)** en Vercel/Supabase | ✅ | |
| Verificar que el captcha valide | | ✅ |
| Activar **protección de contraseñas filtradas** | ✅ | |
| Activar tu **2FA** en `/panel/seguridad/2fa` | ✅ | |
| Verificar que el 2FA te lo pida al entrar | | ✅ |
| **Probar** preventa, comprobante y cancelación | ✅ | |
| Programar las funciones (preventa, comprobantes, 2FA, captcha…) | | ✅ |
| Aplicar **migraciones** a la base de datos | | ✅ |
| **Desplegar** los cambios al sitio en vivo | | ✅ |
| Corregir cualquier falla que encuentres al probar | | ✅ |

---

## 📞 Cómo trabajamos

Cuando termines **cada sección**, mándame un mensaje cortito como:
- *"Ya activé Confirm email"* (sección 1)
- *"Ya activé la protección de contraseñas"* (2c)
- *"Ya activé mi 2FA"* (2d)
- *"Ya probé la preventa, todo bien"* (3)

Y yo hago de inmediato la parte que dependa de eso. **Tú pones los clics; yo pongo el resto.** 💖

> 📌 **Recuerda:** esta guía es solo lo **NUEVO**. Lo demás (catálogo real, datos bancarios, tarifas de envío, textos legales, limpiar el demo) sigue en tu guía maestra **`PASOS-PARA-TI.md`**.
