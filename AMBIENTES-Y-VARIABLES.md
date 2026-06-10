# Saskesita — Ambientes (staging + producción) y variables por entorno

_Guía práctica para separar **pruebas** de **producción** y manejar las variables/APIs por entorno, a la medida del stack real de Saskesita._
_Fecha: 10 de junio de 2026. Léela junto con `ESTADO-Y-PENDIENTES.md` y `AUDITORIA-PRODUCCION.md`._

> **Resumen en una línea:** hoy todo (incluidas las pruebas E2E) golpea **un solo** proyecto de Supabase y un solo deploy de Vercel. Esta guía te lleva a tener **dos ambientes** — un **staging gratis** para probar y un **producción** limpio para vender — sin pagar nada para empezar.

---

## 1) Por qué dos ambientes (el problema de hoy)

Hoy el proyecto tiene **un solo entorno real**:

- **Vercel**: el deploy en `https://saskesita-shop.vercel.app` es el único, y se publica **manual por CLI** (`vercel --prod ...`). No hay Preview ni auto-deploy.
- **Supabase**: el proyecto `hnhregqfoosabkworvgt` es **a la vez** la BD de desarrollo, de las pruebas y del sitio en vivo.
- **Pruebas E2E (Playwright)**: corren contra `http://localhost:3000`, pero ese servidor de Next lee `saskesita/.env.local`, que **apunta a la BD de producción**. El propio `auth.setup.ts` **inicia sesión y crea sesiones** con las cuentas `qa.*`, y la suite ejecuta flujos de mutación (carrito, checkout, panel admin) **sobre los datos reales**.

**Riesgos concretos de no separar:**

1. **Ensuciar/corromper datos reales.** Una prueba que cree un pedido, valide un pago o ajuste inventario lo hace sobre la BD que verá la clienta.
2. **Cuenta peligrosa en producción.** `qa.admin@saskesita.test` es **admin real** en el sitio público (lo marca la auditoría, área 2). Quien tenga esa contraseña administra la tienda en vivo.
3. **No poder limpiar la demo.** Al lanzar hay que borrar productos/pedidos semilla y cuentas `qa.*`, pero **las 151 pruebas dependen de esos datos** (ver `ESTADO-Y-PENDIENTES.md`, pendiente #6). Sin un staging que los tenga, no puedes limpiar producción sin romper las pruebas.
4. **Experimentar = riesgo.** Probar una migración nueva, un cambio de RLS o credenciales de Mercado Pago contra producción puede tumbar el sitio.

**La solución:** un ambiente **staging** (idéntico en estructura, datos de juguete) donde se prueba y se rompe sin miedo, y un **producción** limpio que solo se toca para lanzar versiones ya probadas.

---

## 2) Vercel — Production vs Preview, y cómo scopea variables

Vercel ya distingue **tres entornos** de forma nativa (no hay que crear nada nuevo):

| Entorno Vercel | Qué es | URL | Cuándo se usa |
|---|---|---|---|
| **Production** | El sitio en vivo | `saskesita-shop.vercel.app` (luego el dominio) | Deploy de la rama de producción (`main`) o `vercel --prod` |
| **Preview** | Un deploy temporal por rama/PR | URL única autogenerada por deploy | Cualquier rama distinta de producción, o cada PR |
| **Development** | Tu máquina | `localhost:3000` | `npm run dev` (lee `.env.local`) |

### Cómo Vercel scopea las variables

En **Project Settings → Environment Variables**, cada variable se asigna a uno o varios de esos tres entornos con un checkbox (**Production / Preview / Development**). Así, **la misma clave** (`NEXT_PUBLIC_SUPABASE_URL`) puede tener:

- un valor **en Production** → apunta a Supabase **producción** (`hnhregqfoosabkworvgt`),
- otro valor **en Preview** → apunta a Supabase **staging** (el 2º proyecto),

y Vercel inyecta el correcto según qué deploy se esté construyendo. **No hay que cambiar código.**

### Estrategia de ramas recomendada

```
main          → Vercel Production  → Supabase PRODUCCIÓN  (datos reales)
staging       → Vercel Preview     → Supabase STAGING     (datos de juguete)
(cada PR)     → Vercel Preview     → Supabase STAGING
```

- Hoy el deploy es manual (`vercel --prod`). El siguiente paso natural (pendiente #18 de la auditoría) es **conectar GitHub → Vercel** para que:
  - push a `main` → republica **Production** automáticamente,
  - push a `staging` o abrir un PR → genera un **Preview** que usa la BD de staging.
- Mientras no conectes auto-deploy, puedes seguir publicando producción con el CLI de siempre y crear Previews bajo demanda con `vercel` (sin `--prod`).

> Importante: las variables `NEXT_PUBLIC_*` se **incrustan en el bundle en build**. Por eso cada entorno debe traer su propio valor **antes** de construir; cambiar la variable después no afecta un deploy ya hecho.

---

## 3) Supabase — staging: 2º proyecto gratis (recomendado) vs branching

Necesitas una **segunda base de datos** para que staging no toque producción. Dos caminos:

| Opción | Qué es | Costo | Recomendación |
|---|---|---|---|
| **(a) 2º proyecto Supabase** | Crear otro proyecto independiente (p. ej. "Saskesita-staging") en la misma cuenta | **Gratis** (plan Free) | ✅ **Empieza por aquí** |
| **(b) Branching de Supabase** | Ramas efímeras de BD ligadas a ramas de Git | Requiere **plan Pro (~$25/mes)** | Más adelante, cuando ya pagues Pro |

**Recomendación: opción (a)** — es gratis y suficiente para separar pruebas de producción hoy mismo. Branching es más elegante (una BD por PR), pero **no aplica en Free**; déjalo para cuando muevas producción a Pro (que de todos modos hará falta por always-on + backups, según la auditoría).

> Recordatorio del plan Free: un proyecto Supabase **se pausa tras ~7 días de inactividad**. Para staging eso es aceptable (lo reactivas con un clic cuando vas a probar). Para producción **no** — ese es uno de los motivos para subir producción a Pro al lanzar.

### Qué replicar en el proyecto de staging

El objetivo es que staging tenga **la misma estructura y datos de juguete** que las pruebas esperan:

1. **Crear** el proyecto nuevo en Supabase (anota su `Project URL`, `anon key` y `service_role key` desde **Project Settings → API**).
2. **Correr las migraciones `0001`–`0010`** en orden. Ya están versionadas en `saskesita/supabase/migrations/` y `saskesita/supabase/aplicar_todo.sql` las une. Notas:
   - `0003_seed.sql` → carga los **productos/pedidos demo** que las pruebas necesitan.
   - `0007_auto_confirmar_email_mvp.sql` → autoconfirma correos: perfecto para staging (registro inmediato en pruebas).
   - `0010` → endurecimiento de seguridad/rendimiento (déjalo igual que producción).
3. **Crear las cuentas QA** en staging (`qa.cliente@saskesita.test` y `qa.admin@saskesita.test`) con las mismas contraseñas que usa `.env.test.local`, y darle rol admin a la de admin. Así las 151 pruebas pasan contra staging sin cambios.
4. (Opcional) **Storage**: crear el bucket `productos` (la migración `0009` ya define sus políticas) si tus pruebas suben imágenes.
5. En staging, **Authentication → URL Configuration**: Site URL y Redirect URLs apuntando a `http://localhost:3000` (dev/pruebas) y a la URL de Preview de Vercel.

> Con esto, **producción puede limpiarse** (borrar demo + cuentas `qa.*` al lanzar) sin romper las pruebas, porque la demo y las cuentas QA **viven en staging**.

---

## 4) Tabla de variables por entorno

Las 8 variables que pide el proyecto (más las dos auxiliares que ya usa el código: `NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY` no es parte del alcance pedido pero existe). **Dónde se define cada una:**

- **Dev local** → `saskesita/.env.local` (gitignored).
- **Staging** → scope **Preview** en Vercel (+ el panel de Supabase staging para las suyas).
- **Producción** → scope **Production** en Vercel (+ panel de Supabase producción).

| Variable | Dev local (`.env.local`) | Staging (Vercel **Preview**) | Producción (Vercel **Production**) | Dónde nace el valor |
|---|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto que uses para desarrollar (normalmente **staging**) | URL de Supabase **staging** | URL de Supabase **producción** (`hnhregqfoosabkworvgt`) | Supabase → Project Settings → API → Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon key de ese proyecto | anon key de **staging** | anon key de **producción** | Supabase → Project Settings → API → anon/public key |
| `SUPABASE_SERVICE_ROLE_KEY` | la de **staging** (solo si pruebas webhook MP) | service_role de **staging** | service_role de **producción** | Supabase → Project Settings → API → service_role (¡secreta!). **Solo** la usa el webhook de Mercado Pago (`confirmar_pago_externo`); el panel admin **no** la necesita (usa RLS). |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` | URL de Preview de Vercel (o el dominio de staging) | `https://saskesita-shop.vercel.app` → luego `https://saskesitashop.com.mx` | Lo defines tú; debe coincidir con la URL pública del entorno |
| `RESEND_API_KEY` | vacía o key de prueba (sin ella, no manda correos y la app sigue) | key de prueba de Resend (entrega solo a tu correo si no hay dominio) | key dedicada **"Saskesita" (Sending access)** con el dominio verificado | Resend → API Keys. ⚠️ **Rotar** la `re_28Bp8…` que quedó expuesta en el chat |
| `EMAIL_FROM` | `Saskesita <onboarding@resend.dev>` (modo prueba) | `Saskesita <onboarding@resend.dev>` | `Saskesita <hola@saskesitashop.com.mx>` (requiere dominio verificado en Resend) | Lo defines tú según el dominio |
| `MERCADOPAGO_ACCESS_TOKEN` | token **sandbox** (TEST-…) o vacío | token **sandbox** (TEST-…) | token de **producción** (APP_USR-…) | Mercado Pago → Tus integraciones → Credenciales. ¡Nunca mezclar sandbox con producción! |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | site key de prueba de Cloudflare Turnstile | site key de prueba/staging | site key de **producción** del dominio real | Cloudflare → Turnstile. **Nota:** hoy esta variable **aún no se usa en el código** (no aparece en `src/`); déjala lista para cuando se integre el captcha |

**Reglas de oro:**

- Las `NEXT_PUBLIC_*` son **públicas** (van al navegador); no metas secretos ahí. La `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY` y `MERCADOPAGO_ACCESS_TOKEN` son **secretas** → solo en `.env.local` (local, gitignored) y en Vercel.
- **Nunca** uses credenciales de **producción** en staging ni al revés. Un token de Mercado Pago de producción en staging cobraría de verdad.
- Cada variable en Vercel se marca con el checkbox del entorno correcto (Production y/o Preview y/o Development).

---

## 5) Apuntar las pruebas E2E a staging (que dejen de tocar producción)

**Cómo funcionan hoy (el detalle clave):** Playwright corre contra `http://localhost:3000` con `reuseExistingServer: true`. Es decir, las pruebas usan el **servidor de Next en tu máquina**, y ese servidor lee `saskesita/.env.local`. Por lo tanto **la BD que tocan las pruebas es la que esté en `.env.local`** — hoy, producción.

Además, `playwright.config.ts` hace `process.loadEnvFile?.(".env.test.local")`, pero ese archivo **solo contiene las credenciales de las cuentas QA** (`QA_CLIENTE_*`, `QA_ADMIN_*`), **no** las URLs de Supabase. Las URLs salen de `.env.local`.

**La solución (sin tocar código):** hacer que el servidor local de Next use **staging** durante las pruebas. Dos formas:

- **Forma A — apuntar `.env.local` a staging para desarrollar/probar (recomendada):**
  Pon en `saskesita/.env.local` las claves de **staging** (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, etc.). Así, tanto `npm run dev` como `npm run test:e2e` operan sobre staging, y producción solo se construye en Vercel con sus propias variables (scope Production). Es lo más simple y lo que evita pisar producción por accidente.
  > _Nota: la edición de `.env.local`/`.env.example` la hace **otro agente en paralelo**; aquí solo se describe el objetivo._

- **Forma B — credenciales QA de staging en `.env.test.local`:**
  Las cuentas `qa.cliente@saskesita.test` / `qa.admin@saskesita.test` deben **existir en staging** (paso 3 de la sección anterior) con las mismas contraseñas que tiene `.env.test.local`. Como `auth.setup.ts` se loguea contra el sitio en `localhost:3000`, en cuanto ese servidor apunte a staging (Forma A), el login QA caerá en la BD de staging automáticamente. Si en el futuro las contraseñas QA difieren entre entornos, se actualizan en `.env.test.local`.

**Verificación de que las pruebas ya NO tocan producción:**

1. Confirma que `.env.local` tiene la **URL de staging** (no `hnhregqfoosabkworvgt`).
2. Reinicia `npm run dev` (para que recargue el `.env.local`).
3. Corre `npm run test:e2e` y comprueba en el panel de **Supabase staging** (Logs / Table Editor) que ahí aparecen los pedidos/movimientos de las pruebas, y que **producción no cambió**.

> Beneficio extra: ahora puedes añadir las **pruebas de mutación** que pedía la auditoría (crear pedido real, validar pago) sin miedo, porque corren contra staging.

---

## 6) Checklist para levantar staging (paso a paso)

**A. Supabase staging (gratis)**
- [ ] Crear proyecto nuevo en Supabase (nombre: "Saskesita-staging").
- [ ] Copiar de **Project Settings → API**: `Project URL`, `anon key`, `service_role key`.
- [ ] Correr migraciones `0001`–`0010` (en orden, o con `supabase/aplicar_todo.sql`).
- [ ] Verificar que `0003_seed.sql` cargó los productos/pedidos demo.
- [ ] Crear cuentas QA (`qa.cliente@…`, `qa.admin@…`) con las contraseñas de `.env.test.local`; dar rol **admin** a la de admin.
- [ ] (Opcional) Crear bucket `productos` en Storage.
- [ ] **Auth → URL Configuration**: Site URL + Redirect URLs = `http://localhost:3000/auth/callback` y la URL de Preview de Vercel.
- [ ] (Recomendado) Activar **Leaked Password Protection** también aquí.

**B. Variables locales (dev + E2E)**
- [ ] En `saskesita/.env.local`, poner las claves de **staging** (URL + anon key; service_role solo si pruebas webhook MP). _(Lo aplica el agente que edita los `.env`.)_
- [ ] Reiniciar `npm run dev`.
- [ ] Correr `npm run test:e2e` y verificar en Supabase **staging** que ahí caen los datos (producción intacta).

**C. Vercel (scoping de variables por entorno)**
- [ ] En **Project Settings → Environment Variables**, para cada variable de la tabla:
  - valor de **staging** → marcar checkbox **Preview**,
  - valor de **producción** → marcar checkbox **Production**.
- [ ] Dejar las claves de **producción** apuntando a `hnhregqfoosabkworvgt` (no tocarlas).
- [ ] (Cuando quieras auto-deploy) Conectar **GitHub → Vercel**: `main` → Production, rama `staging`/PRs → Preview.

**D. Ramas Git (opcional pero recomendado)**
- [ ] Crear rama `staging` a partir de `main`.
- [ ] Convención: trabajar en `staging`/feature branches (→ Preview + Supabase staging) y mergear a `main` solo lo ya probado (→ Production + Supabase producción).

**E. Al lanzar (cuando producción esté listo)**
- [ ] Limpiar demo en **producción**: borrar productos/pedidos semilla y cuentas `qa.*` (las pruebas siguen vivas porque esos datos están en staging).
- [ ] Subir producción de Supabase a **Pro** (always-on + backups) y Vercel a **Pro** (uso comercial).
- [ ] Cambiar `NEXT_PUBLIC_SITE_URL`, `EMAIL_FROM` y URLs de Auth al **dominio real** (`saskesitashop.com.mx`) en el scope Production.

---

### Apéndice — mapa rápido "qué entorno usa qué"

| | Dev local | Staging | Producción |
|---|---|---|---|
| **Frontend** | `localhost:3000` (`npm run dev`) | Vercel **Preview** | Vercel **Production** (`saskesita-shop.vercel.app` → dominio) |
| **Base de datos** | Supabase staging (vía `.env.local`) | Supabase **staging** (2º proyecto Free) | Supabase **producción** (`hnhregqfoosabkworvgt`) |
| **Variables** | `.env.local` + `.env.test.local` | scope **Preview** de Vercel | scope **Production** de Vercel |
| **Mercado Pago** | sandbox | sandbox | producción |
| **Pruebas E2E** | corren aquí, ahora contra **staging** | (se ejecutan desde local apuntando aquí) | **nunca** |
| **Deploy** | — | `vercel` (sin `--prod`) o push a `staging` | `vercel --prod …` o push a `main` |
