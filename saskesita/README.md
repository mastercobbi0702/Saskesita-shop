# Saskesita · tienda web

Código de la tienda web de **Saskesita**: coleccionables japoneses (figuras, blind box, peluches, snacks y más), con base en Acapulco, México. Incluye la tienda pública (catálogo, ficha, carrito, checkout y «Mi pedido») y el **panel** de la dueña y su personal (`/panel`).

Cobro en la fase 1: **transferencia** (la clienta sube su comprobante y el panel lo revisa) y **contra entrega** en Acapulco. El código de **Mercado Pago** existe, pero está apagado: se enciende desde Configuración cuando se cumplen sus condiciones (ve el runbook de la 0036, anexos H y J).

> Para el uso diario del panel está el [manual de la dueña](../docs/manual-duena.md). Este README es para quien mantiene el código.

---

## Stack

| Pieza | Versión (de `package.json`) |
|---|---|
| Next.js (App Router, `proxy.ts` en lugar de `middleware.ts`) | `^16.5.0` |
| React / React DOM | `19.3.1` |
| TypeScript | `^5` |
| Tailwind CSS (PostCSS) | `^4` |
| Supabase: Postgres 17, Auth (con TOTP), Storage, `pg_cron` y `pg_net` | `@supabase/supabase-js ^2.120.0`, `@supabase/ssr ^0.12.7` |
| Validación | `zod ^4.6.7` |
| Correo | Resend (API HTTP, sin SDK) |
| Observabilidad | `@sentry/nextjs ^10.78.0`, `@vercel/analytics`, `@vercel/speed-insights` |
| Pruebas | Vitest `^4.1.8`, Playwright `^1.65.2`, `@axe-core/playwright` |
| Hosting | Vercel (con Vercel Cron) |

> **Next 16 no es el Next que conoces.** Antes de escribir código, lee la guía que corresponda en `node_modules/next/dist/docs/` (ve `AGENTS.md`).

---

## Requisitos

- **Node 22.** Es la versión del workflow de BD en CI y la que piden los scripts de respaldo. El workflow `ci.yml` todavía usa Node 20.
- **npm 10.** Usa `npm ci`. Si corres `npm install`, revisa el diff de `package-lock.json`: npm 10.8 borra los campos `libc`.
- **Docker** (Docker Desktop en macOS), para la pila local de Supabase.
- **CLI de Supabase 3.5.0.** Con la CLI v3, `supabase db push` sin `--remote` apunta a la base **local**.

---

## Arranque local

```bash
cd saskesita
npm ci                        # también activa el hook pre-push (core.hooksPath ../.githooks)
supabase start                # levanta Postgres, Auth, Storage, Studio y Mailpit en Docker
supabase db reset             # aplica todas las migraciones de supabase/migrations/ (incluye el seed de 0003)
node scripts/sembrar-qa.mjs   # crea las cuentas QA que usan los e2e
npm run dev                   # http://localhost:3000
```

- `supabase status` muestra las URL y las claves **locales**. Cópialas a tu archivo de entorno local (`.env.local`, no versionado).
- Si la pila trae contenedores viejos, corre `supabase stop` y luego `supabase start` antes del `db reset`.
- Los puertos por defecto de `supabase/config.toml` son API `54321`, BD `54322` y Studio `54323`. Si tienes varias pilas a la vez, cambia el `project_id` y los puertos **solo en tu copia local** y no los commitees (`git update-index --skip-worktree supabase/config.toml`).

### Variables de entorno

Estos son los nombres que lee el código (sacados con `grep process.env`). **Nunca commitees valores.** En producción viven en Vercel.

**Aplicación**

| Nombre | Dónde se usa |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Cliente y servidor |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Cliente y servidor (sujeta a RLS) |
| `SUPABASE_SERVICE_ROLE_KEY` | **Solo en el servidor.** Se salta la RLS. |
| `NEXT_PUBLIC_SITE_URL` | URL base: enlaces de correo, OAuth y SEO |
| `SK_SECRETO_ENLACES` | Firma de los enlaces de «Mi pedido» |
| `CRON_SECRET` | Autoriza `/api/cron/*` y `/api/avisos/procesar` |
| `RESEND_API_KEY`, `EMAIL_FROM` | Envío de correo. Si `RESEND_API_KEY` está vacía, no sale ningún correo. |
| `ENFORCE_2FA` | Con `1`, el proxy lleva al personal sin TOTP a `/panel/seguridad/2fa` |
| `MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_WEBHOOK_SECRET` | Mercado Pago (fase 2) |
| `SENTRY_DSN` | Sentry (opcional) |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | Google Analytics, solo con consentimiento |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Captcha de Cloudflare Turnstile |
| `TZ` | Zona horaria de los procesos de Node |

Vercel define `VERCEL_ENV`, `VERCEL_GIT_COMMIT_SHA` y `NEXT_PHASE`. `NODE_ENV` y `CI` son las estándar.

**Pruebas y scripts**

| Nombre | Para qué |
|---|---|
| `SUPABASE_TEST_URL`, `SUPABASE_TEST_ANON_KEY`, `SUPABASE_TEST_SERVICE_ROLE_KEY` | Alternativa a las de la aplicación para las suites de BD |
| `SUPABASE_DB_URL` | Conexión directa a Postgres para la limpieza de pruebas. Sin ella se usa la BD local. |
| `QA_ADMIN_EMAIL`, `QA_ADMIN_PASSWORD`, `QA_CLIENTE_EMAIL`, `QA_CLIENTE_PASSWORD` | Cuentas de `sembrar-qa.mjs` y `auth.setup.ts` (en `.env.test.local`) |
| `PRUEBA_ENCENDIDO`, `PRUEBA_ENSAYO`, `PRUEBA_CARGA`, `LIMPIEZA_HUERFANOS` | Activan las pruebas que corren solas (ve `tests/README.md`) |
| `PRESUPUESTO`, `PERF_BASE` | Presupuesto de rendimiento y sondas (`scripts/perf/`) |

---

## Scripts de npm

| Script | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` / `npm run start` | Build de producción y servidor |
| `npm run lint` | ESLint |
| `npm run format` / `npm run format:check` | Prettier |
| `npm test` | Todas las suites de Vitest. Las de BD se saltan si no hay credenciales. |
| `npm run test:ci` | Unitarias y de contrato (lo que corre el CI rápido) |
| `npm run test:db` | Integración y RLS (necesita la pila local) |
| `npm run test:unit` · `test:contract` · `test:integracion` · `test:rls` | Cada proyecto por separado |
| `npm run test:watch` | Vitest en modo interactivo |
| `npm run test:e2e` | Playwright, todos los proyectos |
| `npm run test:e2e:dinero` | Solo los e2e que completan compras y mueven dinero |
| `npm run test:e2e:ui` / `test:e2e:report` | Interfaz y reporte de Playwright |
| `npm run perf:presupuesto` | Trinquete de rendimiento sobre `.next/`. Va después de `npm run build`. |
| `npm run types:db` | Regenera `src/types/supabase.ts` **desde el proyecto de producción**. No lo corras sin permiso del responsable. |

Scripts sueltos:

- `scripts/sembrar-qa.mjs`: cuentas QA para los e2e (después de cada `db reset`).
- `scripts/presupuesto-rendimiento.mjs`: lo usa `perf:presupuesto`.
- `scripts/perf/`: sondas de laboratorio.
- `../scripts/respaldar-comprobantes.mjs` (en la raíz del repo): respalda los buckets privados `comprobantes` y `reembolsos`. Necesita Node 22 o superior.

---

## Pruebas

El detalle de cada suite está en [`tests/README.md`](tests/README.md) y la matriz en `tests/MATRIZ-DE-PRUEBAS.md`.

| Nivel | Dónde | Cómo se corre |
|---|---|---|
| Unitarias | `tests/unit/` | `npm run test:unit` (sin BD) |
| Contrato (webhook de Mercado Pago) | `tests/contract/` | `npm run test:contract` |
| Integración (RPC de dinero, plazos, invariantes) | `tests/integracion/` | `npm run test:integracion` (pila local) |
| RLS (aislamiento entre clientas y roles) | `tests/rls/` | `npm run test:rls` (pila local) |
| E2E | `tests/*.spec.ts` | `npm run test:e2e` |
| E2E de dinero | `tests/*.dinero.spec.ts` | `npm run test:e2e:dinero` |
| Presupuesto de rendimiento | `scripts/presupuesto-rendimiento.json` | `npm run build && npm run perf:presupuesto` |

**Proyectos de Playwright** (por sufijo de archivo): `publico`, `dinero`, `cliente`, `admin`, `movil`, `a11y` (axe-core) y `encendido`. El proyecto `setup` inicia sesión con las cuentas QA. Playwright levanta `npm run build && npm run start` en `http://localhost:3000`; en local reutiliza un servidor que ya esté corriendo.

Notas:

- Las suites de BD solo corren contra la **pila local**. La limpieza borra solo lo que lleva la `MARCA` de la corrida y se niega a correr contra una base que no sea local.
- Si la máquina va justa de memoria, usa `--workers=2`.
- **Presupuesto de rendimiento:** si una ruta se pasa por ruido de versión, sube solo el tope de esa ruta a `ceil(medido × 1.02 × 10) / 10` y explícalo en el PR. Para fijar toda la línea base: `npm run perf:presupuesto -- --linea-base`.
- Las pruebas que tocan permisos o datos globales (encendido de la fase 3, ensayo, carga de 1000 flujos) se corren aparte, con variables `PRUEBA_*` (ve `tests/README.md`).

**CI** (`.github/workflows/`):

- `ci.yml`: lint, `tsc --noEmit`, `test:ci`, build y presupuesto de rendimiento.
- `pruebas-bd.yml`: levanta Supabase en el runner (Node 22) y corre `test:db` y `test:e2e:dinero`.
- `secrets.yml`: busca secretos en todo el historial con gitleaks.
- El hook `.githooks/pre-push` corre lint y tipos antes de cada push.

---

## Migraciones y runbooks de producción

- Las migraciones están en `supabase/migrations/`, numeradas y en orden (`0001_` … `0044_`). Cada cambio de esquema es una migración nueva: no se editan las que ya están aplicadas.
- Las reversas están en `supabase/reversa/` y en `docs/runbooks/*.reversa.sql`. Los fragmentos que se corren a mano (encendido de la fase 3, programación de avisos con Vault, invariantes) están en `supabase/snippets/`.
- En local: `supabase db reset` aplica todo desde cero.
- **En producción se aplican a mano en el SQL Editor**, siguiendo su runbook y siempre después de un respaldo con datos (el plan gratuito de Supabase no guarda respaldos de datos).

| Migración | Runbook (`docs/runbooks/`) |
|---|---|
| 0035 · arreglo del vencimiento | `0035-arreglo-vencimiento.md` |
| 0036 + 0037 · pedido confiable (fase 3), encendido y cierre | `0036-pedido-confiable.md` |
| 0038 · modelo de descubrimiento (fase 7a) | `m1-descubrimiento-modelo.md` |
| 0039 · «Avísame» (fase 4) | `0039-avisame.md` |
| 0040 + 0041 · preventas (fase 5) | `0040-preventas.md` |
| 0042 · panel «Hoy» (fase 6) | `fase6-panel-hoy.md` |
| 0043 + 0044 · búsqueda del catálogo (fase 7b) | `m2-m3-buscar-catalogo.md` |
| Operación sin migración | `fase2-velocidad.md`, `fase8-extras.md` |

**Trabajos programados**

- **Vercel Cron** (`vercel.json`, en UTC): `/api/cron/stock-bajo` a las 15:00, `/api/cron/liberar-reservas` a las 07:00 y `/api/cron/vencer-anticipos` a las 16:00.
- **`pg_cron`** (desde la 0036): `recordatorios-saskesita` cada hora, `resumen-retrasos-saskesita` a las 14:00 UTC (detector de retrasos y resumen diario a la tienda) y `mantenimiento-saskesita` a las 10:30 UTC.
- **`avisos-saskesita`**: lo programa `supabase/snippets/0036_programar_avisos.sql` (necesita Vault). Vacía la bandeja `avisos` llamando a `/api/avisos/procesar`.

**Tipos de la BD:** `src/types/supabase.ts` se genera; `src/types/database.ts` lleva los tipos a mano del dominio.

---

## Despliegue en Vercel

- La aplicación y su `vercel.json` viven en `saskesita/`, que es la carpeta raíz del proyecto en Vercel [por confirmar en el dashboard]. Cada push a `main` despliega producción y cada PR genera un *preview*.
- Las variables de entorno se configuran en Vercel por entorno. **Preview no debe tener claves de producción.**
- **Orden con migraciones:** la migración se aplica en producción con su runbook **antes** del merge (o en el paso que diga el runbook) y después se fusiona el PR. Algunas fases piden desplegar y encender sin pausa: sigue el runbook al pie de la letra.
- **Reversa:** primero el código (revert del merge o *Instant Rollback*; en el plan Hobby, después haz «Undo rollback» o `vercel promote` del despliegue bueno) y después la base, con su reversa.
- Después de cambiar algo en `configuracion` por SQL, vuelve a guardar ese bloque desde el panel para invalidar la caché (`REVALIDATE_ESTABLE_S` = 1 h).
- `/api/health` responde el estado básico para sondas externas.

---

## Estructura

```
saskesita/
├── src/
│   ├── app/
│   │   ├── (tienda)/        # tienda pública: portada, catálogo, producto, carrito, cuenta, «Mi pedido», legales
│   │   ├── (auth)/          # login, registro, recuperar, restablecer, verificar-2fa
│   │   ├── checkout/        # checkout
│   │   ├── panel/           # panel del personal (Hoy, pedidos, comprobantes, envíos, reembolsos, catálogo, portada, configuración…)
│   │   ├── api/             # cron, avisos/procesar, health, webhook de Mercado Pago
│   │   ├── auth/callback/   # OAuth y enlaces de Supabase Auth
│   │   └── p/[token]/       # entrada por enlace firmado a «Mi pedido»
│   ├── components/          # tienda/, pedido/, legal/, legales/, ui/
│   ├── lib/                 # lógica por dominio (avisos, comprobantes, preventas, reembolsos, hoy, portada, datos, auth, supabase…)
│   ├── types/               # supabase.ts (generado) y database.ts
│   ├── proxy.ts             # sesión, 2FA y guardias de ruta (el «middleware» de Next 16)
│   └── instrumentation.ts   # Sentry
├── supabase/
│   ├── migrations/          # 0001…0044
│   ├── reversa/             # reversas de 0036, 0037 y 0040
│   ├── snippets/            # SQL que se corre a mano en producción
│   ├── roles.sql
│   └── config.toml          # pila local (no commitear cambios locales)
├── tests/                   # unit/, contract/, integracion/, rls/, helpers/, fixtures/ y los *.spec.ts de Playwright
├── scripts/                 # sembrar-qa, presupuesto de rendimiento, perf/
├── public/                  # logo, stickers e imágenes estáticas
├── vercel.json              # crons de Vercel
├── playwright.config.ts
└── vitest.config.ts
```

---

## Convenciones

- **Idioma:** código, comentarios, commits y textos para personas en **español de México**. En la interfaz se dice «tienda web», nunca «app».
- **Commits:** estilo convencional en español (`feat(panel): …`, `fix(checkout): …`, `docs(plan): …`).
- **Ramas y PR:** nunca se trabaja directo sobre `main`. Las fases se encadenan en PR que se fusionan en orden; se fusiona solo con la aprobación del responsable y sin `force push`.
- **El dinero se mueve en la base, no en el cliente.** Cobrar, cancelar, compensar y repartir preventas van por RPC `security definer` que revisan el rol (`es_personal`) y los estados. El panel solo hace los cambios de logística que permite `TRANSICIONES` (`src/lib/envios.ts`), y la BD los vuelve a revisar con un trigger.
- **RLS en todas las tablas.** La `service_role` solo se usa en el servidor. Las RPC nuevas revocan `public` y `anon` y conceden solo lo necesario. Cada política nueva lleva su prueba en `tests/rls/`.
- **Correos:** pasan por la bandeja `avisos` (con clave de idempotencia y caducidad), nunca se mandan directo desde una acción. Hay una plantilla por tipo en `src/lib/avisos/plantillas/`; `tsc` falla si falta alguna.
- **Plazos:** se leen de `configuracion.plazos` y se copian a cada pago al crearlo.
- **Server Actions** en archivos `"use server"` (que solo exportan funciones async). La lógica pura va en módulos aparte para poder probarla con unitarias.
- **Accesibilidad:** contraste AA y foco visible. Los e2e `a11y` usan axe-core.
- **Rendimiento:** nada sube sin pasar `perf:presupuesto`.
- **Secretos:** nunca en el repo. Los archivos `.env*` no se versionan y `gitleaks` revisa los commits.
- **Archivos que no se commitean:** cambios locales a `supabase/config.toml` y cualquier `.env*`. Agrega los archivos por nombre (nada de `git add -A`).
