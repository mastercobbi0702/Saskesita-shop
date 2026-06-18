# 🔍 Informe de Auditoría de Producción — Saskesita Shop

> **Fecha:** 2026-06-13
> **Alcance:** repo completo (`saskesita/` + migraciones + tests + docs). 151 archivos TS, 15 migraciones SQL, 16 specs E2E, 67 commits.
> **Stack:** Next.js 16.2.7 (App Router) · React 19.2 · TypeScript strict · Supabase (Postgres 17.6) · Mercado Pago · Resend · Vercel.
> **Método:** 9 auditores en paralelo (arquitectura, calidad, git, CI/CD, testing, seguridad BD, seguridad app, operación, performance) + verificadores adversariales por hallazgo grave.
> **Naturaleza:** solo diagnóstico. No se modificó código ni base de datos.

### Leyenda de estado y severidad

- **Estado:** ✅ Implementado · ⚠️ Parcial · ❌ Falta · N/A
- **Severidad:** 🔴 CRÍTICA · 🟠 ALTA · 🟡 MEDIA · 🔵 BAJA
- **Confianza:** *(verif. ✓)* = confirmado por un agente que intentó refutarlo · *(sin verif.)* = evidencia citada pero sin revisión adversarial (límite de sesión).

---

## ⛔ ANTES DE NADA: bloqueante en producción

**El catálogo público probablemente está caído en producción AHORA MISMO.** El código desplegado en `main` consulta la columna `inventario.stock_reservado`, que la migración `0015` introduce pero que **no está aplicada en la nube** (la propia migración dice "NO APLICADA AÚN"). PostgREST devuelve HTTP 400 al pedir una columna inexistente, lo que rompe `/catalogo` y la ficha de producto.

**Confírmalo en 10 segundos:** abre la URL pública de `/catalogo`. Si carga vacío o da error, está confirmado.

**Soluciónalo hoy** (ver [Riesgo #1](#sprint-0--hoy-bloqueante) y [punto 6.0](#60--migración-0015-no-aplicada-en-prod)).

---

# 📊 Resumen ejecutivo

| Fase | Cumplimiento | Nota | Estado general |
|------|:---:|:---:|----|
| 1 · Arquitectura y escalabilidad | 65% | B− | Sólida; deuda de validación y duplicación |
| 2 · Limpieza y calidad | 64% | B− | Buena; falta Prettier y constantes |
| 3 · Git y proceso | 60% | C+ | Higiene de secretos excelente; proceso débil |
| 4 · Ambientes y CI/CD | 42% | D | Migraciones a mano, sin staging, sin rollback de BD |
| 5 · Testing | **17%** | **F** | Cero pruebas del flujo de dinero y de RLS |
| 6 · Seguridad | 71% | B | Diseño fuerte; bloqueante de despliegue + borrado físico |
| 7 · Operación | **20%** | **F** | Sin backups, sin error tracking, sin runbook |
| 8 · Performance | 40% | D+ | Sin paginación ni índices de fecha |

## 🎯 Calificación global: **D+ — NO APTO para vender hoy**

El diseño de seguridad y la calidad de código son **genuinamente buenos** (RLS en las 20 tablas, pagos con firma + idempotencia + precios calculados en servidor, 0 `any`, headers de seguridad completos, authz server-side, 0 secretos en el historial). Por sí solos serían B+/A−.

Pero la **preparación operativa es de F** y hay un **bloqueante activo en producción**. Un sistema que mueve dinero, con el catálogo probablemente caído, **cero backups** y **cero pruebas del flujo de dinero**, no puede certificarse para producción por muy buena que sea su arquitectura. Una vez resueltos los Sprints 0 y 1, el proyecto sube rápidamente a B−/B.

---

# 🚨 Top 10 de riesgos (severidad × probabilidad)

| # | Riesgo | Sev | Prob | Impacto |
|---|--------|-----|------|---------|
| 1 | Catálogo roto en prod (0015 sin aplicar, código la usa) | 🔴 | Casi seguro | La tienda no vende |
| 2 | Sin backups de BD (Free, sin PITR, 0 restores) | 🔴 | Media | Pérdida total irreversible de pedidos/pagos |
| 3 | Flujo de dinero sin pruebas (5.2/5.3/5.4) | 🔴 | Alta | Regresiones corrompen dinero/inventario en silencio |
| 4 | Ceguera total en prod (sin Sentry, webhook traga errores) | 🟠 | Alta | Un pago que falla al confirmarse es invisible |
| 5 | Borrado físico de registros legales (sin auditoría/soft-delete) | 🟠 | Media | Destrucción de comprobantes (riesgo fiscal MX) |
| 6 | `main` despliega directo a prod sin gate (sin PR ni branch protection) | 🟠 | Alta | Un push roto llega a Producción |
| 7 | Migraciones a mano en prod (jsonb_set, deriva repo↔nube) | 🟠 | Alta | Estado de prod no reproducible |
| 8 | Listados sin paginación (N+1) | 🟠 | Media | Degradación y payloads ilimitados al crecer |
| 9 | Checkout sin rate limiting | 🟡 | Media | Spam de pedidos / agotamiento de stock por reservas |
| 10 | 3 vulns npm + sin Dependabot | 🟡 | Baja | postcss XSS transitivo sin vigilancia |

---

# 🗓️ Plan de remediación por sprints

## Sprint 0 — HOY (bloqueante)

| Item | Acción | Esfuerzo |
|------|--------|:---:|
| #1 | Confirmar y aplicar `0015` a prod (o revertir las refs a `stock_reservado`) | ~40 min |

## Sprint 1 — CRÍTICOS (antes de cualquier venta real, ~3 días)

| Item | Acción | Esfuerzo |
|------|--------|:---:|
| 7.4 | Backups `pg_dump` cifrados diarios + **restore probado** + Supabase Pro | ~240 min |
| 7.1 | Sentry + arreglar el `catch {}` silencioso del webhook | ~90 min |
| 5.2 | Suite de integración del flujo de dinero (RPCs) | ~480 min |
| 5.3 | Suite de RLS (usuario A↔B, cliente↔admin) | ~360 min |

## Sprint 2 — ALTOS (~1 semana)

| Item | Acción | Esfuerzo |
|------|--------|:---:|
| 6.13 | Auditoría inmutable + bloquear DELETE físico (soft delete) | ~120 min |
| 3.5 | Branch protection + PR template + flujo de PR | ~45 min |
| 4.4 | Formalizar migraciones (`supabase link` + `db push` en CI) | ~90 min |
| 8.2 | Paginación `.range()` en listados | ~120 min |
| 7.3 | Logs estructurados con correlación | ~120 min |
| 5.4 | E2E de dinero punta a punta en CI contra staging | ~600 min |

## Sprint 3 — MEDIOS (~1 semana)

| Item | Acción | Esfuerzo |
|------|--------|:---:|
| 1.8 / 4.2 | Validación con Zod (env + fronteras) | ~150 min |
| 4.6 | `next@16.2.9` + Dependabot | ~50 min |
| 7.2 | `/api/health` + UptimeRobot | ~45 min |
| 8.1 | Migración de índices (creado_en, pg_trgm, es_preventa) | ~40 min |
| 6.7 | Rate limiting en checkout | ~60 min |
| 6.10 | CHECKs de no-negatividad y dominio | ~45 min |
| 7.5 | Runbook de incidentes + README real | ~150 min |
| 4.1 | Proyecto Supabase de staging | ~90 min |

## Sprint 4 — BAJOS / pulido

| Item | Acción | Esfuerzo |
|------|--------|:---:|
| 2.1 | Prettier + reglas ESLint duras | ~45 min |
| 1.4 / 2.5 / 2.6 | Refactor de duplicación, magic numbers y typo | ~145 min |
| 8.4 | AVIF + recomprimir `logo.png` | ~25 min |
| 5.6 | a11y con `axe-core` | ~90 min |
| 6.2 | `search_path=''` + leaked password protection | ~50 min |
| 1.7 | Tipos de BD generados (`supabase gen types`) | ~45 min |
| 1.5 / 2.7 | Descomposición de componentes/funciones grandes | ~300 min |

---

# ⚡ Quick wins (<30 min cada uno)

1. **`next@16.2.9`** — `cd saskesita && npm i next@16.2.9 eslint-config-next@16.2.9` cierra las 3 vulns sin downgrade. *(~10 min)*
2. **Reportar el error del webhook** — añadir log antes del `return` en `route.ts:150`. *(~5 min)*
3. **`/api/health`** que pinguee la BD. *(~20 min)*
4. **`.github/dependabot.yml`** apuntando a `/saskesita`. *(~10 min)*
5. **Borrar `formatearPrecio` duplicada** en `catalogo.ts:37` e importar de `@/lib/formato`. *(~10 min)*
6. **Corregir typo** `ESTADOS_PEDID0_VACIO` → `estadosPedidoVacio`. *(~10 min)*
7. **`import 'server-only'`** en `admin.ts`. *(~5 min)*
8. **AVIF** — `formats: ['image/avif','image/webp']` en `next.config.ts`. *(~5 min)*
9. **Activar Leaked Password Protection** en Supabase Auth (dashboard). *(~5 min)*
10. **Script `prepare`** en `package.json` que active `core.hooksPath`. *(~10 min)*

---

---

# 📂 Detalle por fases (con soluciones)

# FASE 1 — Arquitectura y escalabilidad · 65%

## 1.1 — Separación de capas ⚠️ 🟡 MEDIA

**Hallazgo:** la separación es razonable (acceso a datos en `src/lib/datos`, lógica crítica en funciones SQL `SECURITY DEFINER`), pero hay 6 puntos donde UI y datos se mezclan: componentes cliente que abren Supabase directo y un Server Component que firma URLs en línea.

**Evidencia:**
- `saskesita/src/app/panel/productos/_componentes/subir-imagenes.tsx:47-72` — componente cliente hace `.from('productos').update` + `storage.upload`.
- `saskesita/src/app/panel/validacion-pagos/page.tsx:42-51` — `storage.createSignedUrl` en línea.
- `saskesita/src/app/cuenta/_componentes/acciones-datos.ts:25-37` — Server Action de datos fuera de `src/lib/datos`.

**Solución:** mover el acceso a datos a la capa y dejar que los componentes solo invoquen acciones.

```ts
// src/lib/datos/acciones-productos.ts
export async function actualizarImagenesProductoAction(productoId: string, urls: string[]): Promise<ResultadoEditar> {
  const admin = await obtenerUsuarioAdmin();
  if (!admin || !admin.activo || admin.rol !== "administradora") return { ok: false, error: "No autorizado." };
  const supabase = await createClient();
  const { error } = await supabase.from("productos").update({ imagenes: urls }).eq("id", productoId);
  return error ? { ok: false, error: "No se pudo guardar." } : { ok: true };
}
```
Mover `acciones-datos.ts` a `src/lib/datos/cuenta.ts` y extraer `firmarComprobantes(pagos)` a la capa de datos. *(~90 min)*

## 1.2 — Estructura por dominio ✅

`src/lib` dividido por dominio (`auth`, `datos`, `pagos`, `correo`, `supabase`); App Router con route groups y `_componentes`. 4 fábricas de cliente Supabase separadas por contexto (`client`/`server`/`admin`/`publico`). No es cajón de sastre. **Sin acción.**

## 1.3 — Acceso a datos centralizado ⚠️ 🟡 MEDIA

**Hallazgo:** el grueso pasa por `src/lib/datos`, pero hay 6 operaciones fuera; 3 son fugas reales (UPDATE clientes mal ubicado, `.update('productos')` desde cliente, signed URLs en page).

**Evidencia:** `acciones-datos.ts:34`, `subir-imagenes.tsx:64-72`, `validacion-pagos/page.tsx:47`.

**Solución:** consolidar esas 3 en `src/lib/datos` (ver 1.1). *(~75 min)*

## 1.4 — Lógica duplicada ⚠️ 🟡 MEDIA

**Hallazgo:**
1. `formatearPrecio` definida idéntica en `formato.ts:4` y `catalogo.ts:37`.
2. Mapa de estados de pedido duplicado en `estado-pedido.ts:16` y `panel/_componentes/etiquetas.tsx:15`.
3. `estadosPedidoVacio()` copiada byte a byte en `admin.ts:141` (con typo) y `reportes-admin.ts:197`.
4. Formateo de fecha inline ×5 (`clientes/page.tsx:10`, `pedidos/page.tsx:33`, etc.).
5. `CLASE_LABEL` duplicada en `formulario-producto.tsx:28` y `subir-imagenes.tsx:23`.

**Solución:**
```ts
// src/lib/pedidos/estado.ts
export const ETIQUETA_ESTADO: Record<EstadoPedido, string> = {
  pendiente_pago: "Pendiente de pago", /* ...resto... */
};
// src/lib/formato.ts
export function formatearFechaHora(iso: string): string {
  return new Date(iso).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" });
}
```
Eliminar `formatearPrecio` de `catalogo.ts` e importar de `@/lib/formato`; unificar `estadosPedidoVacio()` en un solo módulo. *(~60 min)*

## 1.5 — Componentes/funciones grandes ⚠️ 🔵 BAJA

**Hallazgo:** 14 archivos >250 líneas. Peores: `formulario-checkout.tsx` (569), `formulario-producto.tsx` (564), `acciones-productos.ts` (398).

**Solución:** extraer validación a funciones puras (`validarCheckout()`), orquestación a un hook `useCheckout()`, y dividir el JSX en subcomponentes (`PasoDireccion`, `EditorVariantes`). Objetivo: componentes <300, funciones <40. *(~120 min)*

## 1.6 — TypeScript strict + `any` ✅

`strict:true`, **0 `any`** en `src`, `tsc --noEmit` limpio. Usa `unknown` + type guards donde corresponde. **Sin acción.**

## 1.7 — Tipos de BD sincronizados ⚠️ 🔵 BAJA

**Hallazgo:** tipos escritos a mano en `src/types/database.ts`, sin `supabase gen types`. Hoy coinciden, pero el mecanismo es frágil.

**Solución:**
```jsonc
// package.json
"gen:types": "supabase gen types typescript --linked > src/types/database.generated.ts"
```
Tipar los clientes: `createServerClient<Database>(...)`. Añadir check en CI que falle si `gen` produce diff. *(~45 min)*

## 1.8 — Validación de schemas (Zod) ⚠️ 🟡 MEDIA *(verif. ✓: bajó de ALTA)*

**Hallazgo:** sin Zod. Las fronteras se validan a mano: env con `!`, webhook con casts (`body as {type?:string}`), `validarProducto()` ad-hoc. *Mitigado* porque la validación real de pedidos vive en SQL (`crear_pedido`) y el webhook reverifica contra MP.

**Evidencia:** `package.json:14-21`, `client.ts:8-9`, `webhook/route.ts:79-86`.

**Solución:** añadir `zod` y validar las 3 fronteras.
```ts
// src/lib/env.ts
import { z } from "zod";
const esquema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  MERCADOPAGO_ACCESS_TOKEN: z.string().optional(),
  MERCADOPAGO_WEBHOOK_SECRET: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
});
export const env = esquema.parse(process.env);
```
```ts
// Server action
const Entrada = z.object({
  email: z.string().email(),
  items: z.array(z.object({ varianteId: z.string().uuid(), cantidad: z.number().int().positive() })).min(1),
});
const r = Entrada.safeParse(entrada);
if (!r.success) return { ok: false, error: "Datos inválidos" };
```
*(~150 min)*

## 1.9 — Manejo de errores consistente ⚠️ 🟡 MEDIA

**Hallazgo:** patrón `{ok:true}|{ok:false,error}` muy consistente, pero conviven: `ResultadoPagoMP` usa `{estado:'ok'|'error'}`; 16 `catch {}` que tragan el error sin loguear; el webhook responde 200 ante error interno sin alertar.

**Evidencia:** `acciones-pedido.ts:135-148`, `acciones-admin.ts:88`, `webhook/route.ts:150-152`.

**Solución:** unificar el contrato a `{ok}` y reemplazar `catch {}` por `catch (e) { logError('contexto', e); ... }`. El webhook **debe** loguear cuando `confirmar_pago_externo` falla. *(~70 min)*

## 1.10 — Dependencias circulares ✅

`madge --circular` sobre 132 archivos → ninguna. Grafo unidireccional `supabase ← datos/auth ← app`. **Sin acción.**

---

# FASE 2 — Limpieza y calidad · 64%

## 2.1 — ESLint / Prettier ⚠️ 🟡 MEDIA

**Hallazgo:** ESLint configurado (3 warnings, 0 errores). **Prettier NO existe** (sin `.prettierrc` ni script). Faltan reglas: `no-console`, `@typescript-eslint/no-floating-promises`, `eqeqeq`.

**Solución:**
```bash
npm i -D prettier eslint-config-prettier
```
```jsonc
// .prettierrc.json
{ "semi": true, "singleQuote": false, "trailingComma": "all", "printWidth": 80 }
```
```js
// eslint.config.mjs (añadir)
rules: {
  "no-console": ["warn", { allow: ["warn", "error"] }],
  "@typescript-eslint/no-floating-promises": "error",
  "eqeqeq": ["error", "smart"],
}
```
Añadir `"format:check": "prettier --check ."` y un paso en `ci.yml`. *(~45 min)*

## 2.2 — Código muerto ⚠️ 🔵 BAJA

**Hallazgo:** 0 archivos backup/old; `tsc` limpio (sin imports sin usar). Sí hay duplicación (`UMBRAL_STOCK_BAJO` en `admin.ts:21` y `reportes-admin.ts:21`).

**Solución:** centralizar constantes (ver 2.5) y añadir `npx knip` al CI como red de seguridad de dead-code. *(~30 min)*

## 2.3 — `console.log` ✅

8 `console.*`, **todos legítimos** (error boundaries y logging de seguridad del webhook). 0 debug olvidado. **Sin acción.**

## 2.4 — Código comentado / TODOs ✅

0 TODO/FIXME reales (los matches son "TODO" en español o subcadena de "METODO"). 0 bloques de código comentado. **Sin acción.**

## 2.5 — Magic numbers ⚠️ 🟡 MEDIA

**Hallazgo:** `umbralEnvioGratis: 5000` ×2 (`pedidos.ts:40,49`), tolerancia `0.01` (`webhook:135`), `maxAge: 60*60*6` (`acciones-pedido.ts:114`), `setTimeout 3000` (`SeleccionProducto.tsx:91`), `UMBRAL_STOCK_BAJO=3` ×2.

**Solución:**
```ts
// src/lib/constantes.ts
export const UMBRAL_STOCK_BAJO = 3;
export const UMBRAL_ENVIO_GRATIS_DEFECTO = 5000;
export const TARIFAS_ENVIO_DEFECTO = { estafeta: 250, fedex: 300, correos: 100 } as const;
export const COOKIE_PEDIDO_MAXAGE_S = 60 * 60 * 6;
export const TOLERANCIA_PAGO = 0.01;
export const FEEDBACK_AGREGADO_MS = 3000;
```
*(~60 min)*

## 2.6 — Convención de nombres ⚠️ 🔵 BAJA

**Hallazgo:** typo `ESTADOS_PEDID0_VACIO` (cero) en `admin.ts:141`; mezcla `code`/`codigo`; mapas `M`/`MAPA`/`MENSAJES` para el mismo concepto.

**Solución:** renombrar a `estadosPedidoVacio`, unificar `codigo` y estandarizar a `MENSAJES_ERROR`. Documentar la convención (español + anglicismos técnicos permitidos) en `CLAUDE.md`. *(~25 min)*

## 2.7 — Complejidad ⚠️ 🔵 BAJA

**Hallazgo:** top 5: `actualizarProductoAction` (`acciones-productos.ts:244-398`), `crearProductoAction`, `FormularioCheckout.enviar()`, `POST` del webhook, `FormularioProducto`.

**Solución:** mover la orquestación `insertar variante + inventario + rollback` a una función SQL transaccional `actualizar_producto(payload jsonb)` (como `crear_pedido`). Reduce ambas acciones TS a ~30 líneas. *(~180 min)*

---

# FASE 3 — Git y proceso · 60%

## 3.1 — `.gitignore` ✅

Dos `.gitignore` completos. Solo `.env.example` versionado; `.env.local`/`.env.test.local`/`.vercel` correctamente ignorados. **Sin acción.**

## 3.2 — Secretos en el historial ✅

Escaneo de **67 commits**: **0 fugas**. El ref Supabase en `next.config.ts:10` es público por diseño (parte del dominio `.supabase.co`). **Sin acción.**

## 3.3 — Convención de commits ⚠️ 🔵 BAJA

**Hallazgo:** solo ~9% siguen Conventional Commits. Idioma español consistente.

**Solución:**
```bash
npm i -D @commitlint/cli @commitlint/config-conventional
```
```js
// commitlint.config.js
module.exports = { extends: ["@commitlint/config-conventional"], rules: { "subject-case": [0] } };
```
Hook `commit-msg` en `.githooks/` (el repo ya usa `core.hooksPath`). *(~35 min)*

## 3.4 — Pre-commit hooks ⚠️ 🟡 MEDIA

**Hallazgo:** existe `.githooks/pre-push` (lint + tsc), pero **requiere activación manual por clon** (`git config core.hooksPath .githooks`), no es pre-commit y es saltable con `--no-verify`. La red real es el CI.

**Solución:** activación automática:
```jsonc
// saskesita/package.json
"scripts": { "prepare": "git config core.hooksPath ../.githooks || git config core.hooksPath .githooks" }
```
Opción robusta: `husky` + `lint-staged` para validar solo staged. *(~40 min)*

## 3.5 — PR template + protección de rama ❌ 🟡 MEDIA

**Hallazgo:** sin `PULL_REQUEST_TEMPLATE.md`. **Branch protection imposible** (repo privado en plan Free → `gh api .../protection` da 403). **0 PRs** en todo el historial: todo va directo a `main`, que es Producción en Vercel.

**Solución:**
```markdown
<!-- .github/PULL_REQUEST_TEMPLATE.md -->
## Qué cambia
-
## Cómo se probó
- [ ] npm run lint OK
- [ ] npx tsc --noEmit OK
- [ ] npm run build OK
## Checklist
- [ ] Sin secretos en el diff
- [ ] Migraciones SQL incluidas si tocan el schema
```
Habilitar protección (requiere GitHub Pro ~$4/mes o repo público):
```bash
gh api -X PUT repos/mastercobbi0702/Saskesita-shop/branches/main/protection \
  -F required_status_checks.strict=true \
  -F 'required_status_checks.contexts[]=Build, tipos y lint' \
  -F enforce_admins=true \
  -F required_pull_request_reviews.required_approving_review_count=1 -F restrictions=
```
Adoptar flujo de PR (trabajar en `staging`/feature, PR a `main`). *(~45 min)*

---

# FASE 4 — Ambientes y CI/CD · 42%

## 4.1 — Separación dev/staging/prod ⚠️ 🟡 MEDIA *(verif. ✓: bajó de ALTA)*

**Hallazgo:** dev/E2E ya usan Supabase **local Docker** (`.env.local:7`), neutralizando el riesgo de tocar prod. Pero **no existe staging cloud** (Candado 3 pendiente): los Preview de Vercel no tienen BD propia. Solo hay un proyecto cloud real (prod).

**Solución:** crear proyecto Supabase `saskesita-staging` (Free), correr migraciones + seed, y scopear envs en Vercel: valores de staging solo en "Preview", valores de prod solo en "Production". *(~90 min)*

## 4.2 — Validación de env ⚠️ 🟡 MEDIA

**Hallazgo:** sin módulo de validación; `process.env...!` en `client.ts`/`server.ts`. `.env.example` sí documenta las 11 variables (verificadas 1 a 1).

**Solución:** ver `src/lib/env.ts` en [1.8](#18--validación-de-schemas-zod--🟡-media-verif--bajó-de-alta). *(~75 min)*

## 4.3 — Pipeline CI ⚠️ 🟡 MEDIA

**Hallazgo:** `ci.yml` corre `npm ci + lint + tsc --noEmit + build` en push/PR a `main`/`staging`. **Falta:** E2E, `npm audit`, paso de migraciones, y **no es obligatorio para mergear** (sin branch protection).

**Solución:**
```yaml
# añadir job de audit no bloqueante
- run: npm audit --audit-level=high
# cuando exista staging: job E2E
e2e:
  needs: build
  steps:
    - run: npx playwright install --with-deps chromium
    - run: npm run build && npm run start &
    - run: npx playwright test
  env:
    NEXT_PUBLIC_SUPABASE_URL: ${{ secrets.STAGING_SUPABASE_URL }}
    NEXT_PUBLIC_SUPABASE_ANON_KEY: ${{ secrets.STAGING_SUPABASE_ANON_KEY }}
```
*(~120 min)*

## 4.4 — Migraciones versionadas ⚠️ 🟡 MEDIA *(verif. ✓: bajó de ALTA)*

**Hallazgo:** 15 migraciones versionadas y ordenadas, **pero aplicadas a mano vía MCP** y con `jsonb_set` directo en prod (número de WhatsApp). Deriva repo↔nube demostrada (precedente: 0007/0008 "recuperadas al repo"). `config.toml` no enlaza al proyecto remoto.

**Solución:**
```bash
supabase link --project-ref hnhregqfoosabkworvgt
supabase db push   # nunca SQL Editor / jsonb_set a mano para cambios estructurales
```
```yaml
# CI: deploy de migraciones tras merge a main
migrate:
  if: github.ref == 'refs/heads/main'
  steps:
    - uses: supabase/setup-cli@v1
    - run: supabase db push
      env:
        SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}
        SUPABASE_DB_PASSWORD: ${{ secrets.SUPABASE_DB_PASSWORD }}
```
*(~90 min)*

## 4.5 — Deploy / rollback ⚠️ 🟠 ALTA *(verif. ✓)*

**Hallazgo:** auto-deploy por Git bien resuelto (Production=main, Previews por rama). Pero **sin backups de BD, sin PITR y con migraciones solo-forward**: un rollback de código que dependa de un esquema ya migrado deja la app inconsistente, sin forma de revertir.

**Solución:** (1) documentar el rollback de Vercel (Deployments → deploy estable → Promote to Production); (2) subir a Supabase Pro para backups + PITR; (3) disciplina expand/contract en migraciones; (4) escribir migración inversa explícita cuando haga falta revertir esquema. *(~60 min)*

## 4.6 — Dependabot + npm audit ❌ 🟡 MEDIA

**Hallazgo:** sin Dependabot/Renovate. **3 vulns MODERATE** (postcss <8.5.10 XSS, transitiva de next 16.2.7 y @vercel/analytics). `npm audit fix --force` haría downgrade BREAKING — **no aplicar**.

**Solución:**
```yaml
# .github/dependabot.yml
version: 2
updates:
  - package-ecosystem: npm
    directory: /saskesita
    schedule: { interval: weekly }
    open-pull-requests-limit: 5
    groups:
      minor-patch: { update-types: [minor, patch] }
  - package-ecosystem: github-actions
    directory: /
    schedule: { interval: weekly }
```
```bash
cd saskesita && npm i next@16.2.9 eslint-config-next@16.2.9   # arrastra postcss parcheado
npm audit   # confirmar 0 vulnerabilidades
```
*(~50 min)*

---

# FASE 5 — Testing · 17% 🔴

## 5.1 — Inventario de tests ⚠️ 🟠 ALTA *(verif. ✓)*

**Hallazgo:** **0 unit, 0 integración**. Único runner: Playwright (142 tests E2E en 16 specs), todos de presencia/estructura, **no-mutantes**. Los E2E **están excluidos del CI**.

**Solución:**
```bash
cd saskesita && npm i -D vitest @vitejs/plugin-react
```
```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";
import path from "node:path";
export default defineConfig({
  test: { environment: "node", include: ["src/**/*.test.ts"] },
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
});
```
Script `"test:unit": "vitest run"`. *(~120 min)*

## 5.2 — Lógica de dinero sin tests ❌ 🔴 CRÍTICA *(verif. ✓)*

**Hallazgo:** `crear_pedido` (subtotal/envío/saldo/anticipo/reserva), `validar_pago`, `cancelar_pedido`, `canjear_puntos`, `vencer_anticipos_preventa`, `liberar_reservas_vencidas` y el webhook MP (firma, idempotencia, moneda/monto) **no tienen ningún test**.

**Solución:** pruebas de integración contra BD efímera (Supabase local/branch) con `vitest` + `supabase-js`.
```ts
// crear_pedido
const { data, error } = await anon.rpc("crear_pedido", {
  payload: { email, nombre, paqueteria: "estafeta", metodo_pago: "transferencia",
    items: [{ variante_id, cantidad: 1 }], direccion: { /* ... */ } },
});
expect(error).toBeNull();
expect(data.subtotal).toBe(850);
expect(data.total).toBe(850 + 250);
```
Casos mínimos por RPC: envío gratis ≥ umbral, `CONTRA_ENTREGA_FUERA_ZONA` para CP no-Acapulco, `SIN_STOCK`, descuento de saldo, anticipo de preventa; `validar_pago` aprobar/rechazar; `cancelar_pedido` repone stock; `canjear_puntos` insuficientes; webhook idempotente (dos POST no doblan el pago). *(~480 min)*

## 5.3 — Tests de RLS ❌ 🔴 CRÍTICA *(verif. ✓)*

**Hallazgo:** **0 tests** de aislamiento. 20 tablas con RLS y nada verifica que el cliente A no lea pedidos/perfil/direcciones/saldos/comprobantes de B, ni que un cliente no ejecute operaciones de admin.

**Solución:** suite con dos usuarios reales (A, B) + admin.
```ts
const anon = process.env.SUPABASE_ANON_KEY!;
async function asUser(email: string, pass: string) {
  const c = createClient(url, anon);
  await c.auth.signInWithPassword({ email, password: pass });
  return c;
}
it("pedidos: A no lee pedidos de B", async () => {
  const { data } = await A.from("pedidos").select("id").eq("cliente_id", clienteB);
  expect(data).toEqual([]);
});
it("cliente no puede validar_pago", async () => {
  const { error } = await A.rpc("validar_pago", { p_pago_id: algunPago, aprobar: true });
  expect(error).not.toBeNull();
});
it("A no inserta dirección de B", async () => {
  const { error } = await A.from("direcciones").insert({ cliente_id: clienteB, calle: "x", cp: "39300" });
  expect(error).not.toBeNull();
});
```
Cubrir: pedidos, pedido_items, pagos, clientes, direcciones, comprobantes, saldos_a_favor, movimientos_puntos, preventas; y rol cliente vs `validar_pago`/`cancelar_pedido`/`marcar_preventa_lista`/`ajustar_inventario`. Alternativa robusta: pgTAP. *(~360 min)*

## 5.4 — E2E de flujos de dinero ❌ 🔴 CRÍTICA *(verif. ✓)*

**Hallazgo:** ningún flujo de dinero punta a punta. El checkout **nunca crea un pedido** (`checkout.publico.spec.ts:13`); MP no se prueba; aprobar/rechazar transferencias no se prueba; el ciclo de preventa solo verifica textos.

**Solución:** proyecto Playwright `dinero` contra staging con limpieza por test (`globalSetup` con service_role).
```ts
await page.getByPlaceholder("Tu nombre completo").fill("QA Bot");
await page.getByPlaceholder("correo@ejemplo.com").fill("qa+e2e@saskesita.test");
// calle/ciudad/estado/cp 39300...
await page.getByRole("button", { name: /Confirmar pedido/ }).click();
await page.waitForURL(/\/confirmacion\//);
const numero = page.url().split("/").pop()!;
const { data } = await adminDb.from("pedidos").select("subtotal,total").eq("numero", numero).single();
expect(data.subtotal).toBe(850);
```
Specs: `checkout-feliz`, `transferencia` (subir comprobante → aprobar → estado pagado), `mercadopago` (POST al webhook con HMAC válido + idempotencia), `preventa` (anticipo → marcar lista → saldo → validar → vencimiento). *(~600 min)*

## 5.5 — Determinismo ⚠️ 🔵 BAJA *(verif. ✓: REFUTADO de ALTA)*

**Hallazgo:** sin `sleep`/`waitForTimeout`. El verificador refutó la preocupación principal: la cuenta QA es **dedicada y nueva**, y las aserciones del panel son **relativas** (`toBeGreaterThanOrEqual`). Lo único accionable: `retries: 2` enmascara flakiness.

**Solución:**
```ts
// playwright.config.ts
retries: process.env.CI ? 1 : 0,
```
*(~30 min)*

## 5.6 — Accesibilidad automatizada ❌ 🟡 MEDIA

**Hallazgo:** sin `@axe-core/playwright`. Buena base de selectores accesibles, pero 0 verificación WCAG.

**Solución:**
```bash
npm i -D @axe-core/playwright
```
```ts
// tests/a11y.publico.spec.ts
import AxeBuilder from "@axe-core/playwright";
const RUTAS = ["/", "/catalogo", "/carrito", "/checkout", "/login", "/registro"];
for (const ruta of RUTAS) {
  test(`a11y sin violaciones críticas en ${ruta}`, async ({ page }) => {
    await page.goto(ruta);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    const criticas = r.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
    expect(criticas).toEqual([]);
  });
}
```
*(~90 min)*

---

# FASE 6 — Seguridad profunda · 71%

## 6.0 — Migración 0015 NO aplicada en prod ❌ 🔴 CRÍTICA *(confirmado independientemente)*

**Hallazgo:** el código en `main` consulta `inventario.stock_reservado`, pero `0015` (que crea la columna) **no está aplicada en prod** y dice "NO APLICADA AÚN". PostgREST devuelve 400 al embeber una columna inexistente → **el catálogo público y la ficha de producto rompen en producción**. Además, prod queda sin la protección anti-sobreventa.

**Evidencia:**
- `saskesita/src/lib/datos/catalogo.ts:127` y `:252` — `select` embebe `inventario(stock_actual, stock_reservado)`.
- `saskesita/src/lib/datos/catalogo.ts:95` — calcula `disponible = stock_actual - stock_reservado`.
- `saskesita/supabase/migrations/0015_reserva_stock.sql:43` — "NO APLICADA AÚN"; `:52` añade la columna.
- Commit `714b18b` (HEAD de `main`) ya contiene ambos.

**Solución (recomendada): aplicar 0015 a prod.**
```bash
# tras validar en una branch de Supabase
supabase db push
# verificar:
#  - select stock_reservado from inventario limit 1;  (funciona)
#  - existe liberar_reservas_vencidas() y el cron 'liberar-reservas-saskesita'
#  - existe constraint chk_stock_reservado_no_negativo
```
**Mitigación temporal** (si no se puede aplicar ya): revertir en el repo las refs a `stock_reservado` (`catalogo.ts:95,127,252`, `database.ts:114`) y desplegar ese rollback. *(~40 min)*

## 6.1 — Matriz RLS (tabla × operación × rol) ✅ 🔵 BAJA

**Hallazgo:** RLS habilitado en las **20 tablas** (verificado en vivo). UPDATE del cliente con `WITH CHECK`; sin `USING(true)` peligrosas (la única es el SELECT público de `categorias`). Operaciones sin política para roles normales quedan denegadas por defecto (intencional).

**Matriz resumida** (anon | auth=cliente | admin | service_role; ✓(propio)=solo filas propias):

| Tabla | RLS | SELECT | INSERT | UPDATE | DELETE |
|-------|:--:|--------|--------|--------|--------|
| categorias/productos/variantes/inventario | ✓ | público (activo) + admin | admin | admin | admin |
| clientes/direcciones | ✓ | auth(propio)+admin | auth(propio,WITH CHECK) | auth(propio,WITH CHECK)+admin | admin / auth(propio) |
| pedidos/pedido_items/pagos | ✓ | auth(propio)+admin | admin | admin | admin ⚠️(ver 6.13) |
| comprobantes | ✓ | auth(propio)+admin | auth(propio,WITH CHECK)+admin | admin | admin ⚠️ |
| cuenta_puntos/movimientos_puntos/saldos_a_favor | ✓ | auth(propio)+admin | admin | admin | admin |
| configuracion/usuarios_admin/promociones/cupones/... | ✓ | admin | admin | admin | admin |

> `service_role` omite RLS en todas (lo usan las Server Actions/webhook). **Sin acción** salvo lo de 6.13.

## 6.2 — Funciones `SECURITY DEFINER` ⚠️ 🟡 MEDIA

**Hallazgo:** 15 funciones, **todas fijan `search_path`** y validan `es_admin()`/`auth.uid()` antes de escribir. `confirmar_pago_externo`/`vencer_anticipos_preventa` revocadas a service_role. Riesgos menores: `es_admin()` expuesta como RPC a `authenticated` (fuga de info); `crear_pedido` confía en el email del payload; protección de contraseñas filtradas desactivada; algunas funciones viejas usan `search_path='public'` en vez de `''`.

**Solución:**
```sql
create or replace function public.es_admin() returns boolean
language sql security definer stable set search_path = '' as $$
  select exists (select 1 from public.usuarios_admin ua
    where ua.auth_user_id = auth.uid() and ua.activo = true);
$$;
```
Activar Leaked Password Protection (Dashboard → Authentication → Password). *(~50 min)*

## 6.3 — Storage / Realtime ✅ 🔵 BAJA

**Hallazgo:** 2 buckets creados por migración. `productos` público (escritura solo `es_admin()`); `comprobantes` **privado** (cliente solo su carpeta `foldername[1]=auth.uid()`, admin lee todo). Realtime sin tablas publicadas. **Sin acción.**

## 6.4 — Service key en cliente/bundle ✅ 🔵 BAJA

**Hallazgo:** `service_role` solo en `src/lib/supabase/admin.ts:11` (server) y el webhook. Ningún `NEXT_PUBLIC_` sensible (solo `SITE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `TURNSTILE_SITE_KEY` — públicos por diseño). Nada en `.next/static`.

**Mejora:** añadir `import "server-only";` al inicio de `admin.ts` para que un import accidental desde cliente falle explícitamente. *(~5 min)*

## 6.5 — Authz server-side por endpoint/acción ✅ 🔵 BAJA

**Hallazgo:** `proxy.ts` (middleware de Next 16) protege `/panel*` y exige 2FA (aal2). `requiereRol()` hace RBAC server-side. Las acciones de escritura admin validan `obtenerUsuarioAdmin()`+rol (`acciones-productos`, `acciones-config`, `acciones-envios`) **o** usan el cliente autenticado con RLS + RPCs `es_admin()` (`acciones-admin`, `acciones-preventa`, `acciones-cancelacion`). `acciones-datos` valida `getUser()`. El único camino con `service_role` (omite RLS) es el webhook, firmado. **Ninguna acción confía en la identidad enviada por el cliente.**

**Mejora (defensa en profundidad):** añadir un guard explícito `obtenerUsuarioAdmin()` también en `acciones-admin.ts`, que hoy depende solo de RLS+RPC. *(~20 min)*

## 6.6 — Inyección / XSS / uploads / redirects ✅

**Hallazgo:**
- **SQL injection:** N/A — query builder de supabase-js + RPCs parametrizadas; sin SQL concatenado.
- **XSS:** único `dangerouslySetInnerHTML` es JSON-LD **escapado** (`</` → `<`, `producto/[slug]/page.tsx:112`).
- **Uploads:** cliente valida tipo+tamaño Y los buckets imponen `file_size_limit=5MB` + `allowed_mime_types` **server-side** (`0009:13`, `0014:56`).
- **Open redirects:** allowlist `rutaInternaSegura()` (`rutas.ts:13`) en `auth/callback` y `actions.ts`; los redirects del middleware son clones internos.

**Sin acción.** (Nota: el mime se valida por content-type declarado, no por magic bytes — estándar en Supabase, aceptable.)

## 6.7 — Rate limiting ⚠️ 🟡 MEDIA

**Hallazgo:** login/registro/recuperar protegidos con Turnstile (verificado server-side por Supabase) + límites de Supabase Auth. Contacto es solo WhatsApp/mailto (N/A). **El checkout (`crearPedidoAction`) no tiene throttle** → spam de pedidos y agotamiento de stock por reservas.

**Solución:** rate limiting por IP/sesión en el checkout (Vercel KV / Upstash, o tabla de intentos). Ejemplo con Upstash:
```ts
import { Ratelimit } from "@upstash/ratelimit";
const rl = new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(5, "1 m") });
const { success } = await rl.limit(`checkout:${ip}`);
if (!success) return { ok: false, error: "Demasiados intentos. Espera un momento." };
```
*(~60 min)*

## 6.8 — Headers de seguridad / CORS ✅ 🔵 BAJA

**Hallazgo:** en `next.config.ts:83-103`: CSP (con `unsafe-inline` en script y un Report-Only de ensayo sin él), `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, HSTS (2 años, includeSubDomains, preload), `frame-ancestors none`, `object-src none`, `base-uri self`, `form-action self`. Sin CORS wildcard.

**Mejora:** migrar `script-src` a nonce/hash para eliminar `unsafe-inline` (ya hay Report-Only preparado). *(~baja prioridad)*

## 6.9 — Pagos ✅

**Hallazgo (la parte mejor asegurada):**
- **(a) Firma:** webhook verifica HMAC-SHA256 en tiempo constante, **fail-closed en producción** sin secreto (`webhook/route.ts:32-73`).
- **(b) Precios server-side:** `crear_pedido` calcula totales en SQL; el webhook **relee el monto esperado de la BD** y reverifica el pago contra la API de MP, exigiendo moneda MXN (`:107-140`). Nunca confía en montos del cliente/webhook.
- **(c) Idempotencia:** `confirmar_pago_externo` sale temprano si el pago ya está `aprobado`, sin doble descuento de inventario (`0008:23`).

**Sin acción.**

## 6.10 — Constraints de integridad ⚠️ 🟡 MEDIA

**Hallazgo:** bien: `pedidos.numero` UNIQUE+NOT NULL, slugs/sku UNIQUE, `chk_cantidad_positiva`, estados como ENUM, FKs con ON DELETE explícito. **Faltan CHECK de no-negatividad** en `pagos.monto`, `pedidos.total/subtotal/envio_costo`, `pedido_items.precio_unitario`, `productos.precio_base`, `inventario.stock_actual`; `pagos.concepto` sin CHECK de dominio; `clientes.email` nullable sin UNIQUE.

**Solución:**
```sql
-- migración 0016
alter table public.pagos add constraint chk_pagos_monto_no_neg check (monto >= 0);
alter table public.pedidos add constraint chk_pedidos_montos_no_neg
  check (subtotal >= 0 and envio_costo >= 0 and total >= 0);
alter table public.pedido_items add constraint chk_item_precios_no_neg
  check (precio_unitario >= 0 and anticipo_monto >= 0 and saldo_monto >= 0);
alter table public.productos add constraint chk_precio_base_no_neg check (precio_base >= 0);
alter table public.inventario add constraint chk_stock_actual_no_neg check (stock_actual >= 0);
alter table public.pagos add constraint chk_pagos_concepto check (concepto in ('completo','anticipo','saldo'));
```
Validar antes que no haya datos que violen (`select ... where monto < 0`). *(~45 min)*

## 6.11 — Errores expuestos ✅

**Hallazgo:** las acciones devuelven mensajes genéricos ("Correo o contraseña incorrectos", `actions.ts:80`), nunca `error.message` de Postgres. `error.tsx`/`global-error.tsx`/`not-found.tsx` presentes. Anti-enumeración en registro (`:154`) y recuperación. **Sin acción.**

## 6.12 — Datos sensibles en logs/URL ⚠️ 🔵 BAJA

**Hallazgo:** `/confirmacion/[numero]` exige el correo como secreto (cookie o `?email=`); el número solo no revela nada (no es IDOR). Pero acepta `?email=` en la URL → posible fuga en logs de acceso/referer (mitigado por `Referrer-Policy` y `form-action self`).

**Solución:** preferir un token firmado de un solo uso para el acceso de invitados en lugar del email en query. *(~baja prioridad)*

## 6.13 — Auditoría inmutable / soft delete ❌ 🟠 ALTA *(verif. ✓)*

**Hallazgo:** **no existe bitácora** de cambios de pedido/pago (quién/qué/cuándo). La política `_admin_all FOR ALL` permite **DELETE físico** de pedidos → (CASCADE) pagos → comprobantes; `es_admin()` no distingue rol (auxiliar/almacén también borran); `service_role` borra sin RLS. Riesgo legal/fiscal (México: conservación de comprobantes) y de amenaza interna.

**Solución:**
```sql
create table public.auditoria_pedidos (
  id bigint generated always as identity primary key,
  tabla text not null, registro_id uuid not null, accion text not null,
  datos_antes jsonb, datos_despues jsonb,
  actor_auth_uid uuid default auth.uid(), creado_en timestamptz not null default now());
alter table public.auditoria_pedidos enable row level security;
-- solo SELECT para admin; la escribe un trigger SECURITY DEFINER

create or replace function public.audit_pedido() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.auditoria_pedidos(tabla, registro_id, accion, datos_antes, datos_despues)
  values (TG_TABLE_NAME, coalesce(NEW.id, OLD.id), TG_OP, to_jsonb(OLD), to_jsonb(NEW));
  return coalesce(NEW, OLD);
end; $$;
create trigger trg_audit_pedidos after insert or update or delete on public.pedidos
  for each row execute function public.audit_pedido();
-- repetir para pagos
```
Reemplazar la política `FOR ALL` por SELECT/INSERT/UPDATE separadas (sin DELETE), e implementar soft delete (`cancelado_en`). Verificar que las Server Actions con service_role nunca borren pedidos/pagos/comprobantes. *(~120 min)*

---

# FASE 7 — Operación · 20% 🔴

## 7.1 — Error tracking (Sentry) ❌ 🟠 ALTA *(verif. ✓)*

**Hallazgo:** no existe. Solo `@vercel/analytics` (tráfico, no excepciones). Los error boundaries solo hacen `console.error`. **El webhook se traga toda excepción** con `catch {}` que responde 200 (`route.ts:150-152`) — un fallo al confirmar un pago es invisible.

**Solución:**
```bash
npm i @sentry/nextjs && npx @sentry/wizard@latest -i nextjs
```
```ts
// instrumentation.ts
import * as Sentry from "@sentry/nextjs";
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await import("./sentry.server.config");
}
export const onRequestError = Sentry.captureRequestError;
```
```ts
// webhook: reportar antes de tragarse el error
} catch (e) {
  Sentry.captureException(e, { tags: { ruta: "mp-webhook" } });
  return new Response("error", { status: 200 });
}
```
Añadir `Sentry.captureException` en los error boundaries, el ingest a `connect-src` de la CSP, y una alerta para `environment=production`. *(~90 min)*

## 7.2 — Uptime / health ❌ 🟡 MEDIA *(verif. ✓: bajó de ALTA)*

**Hallazgo:** sin `/api/health` ni monitor externo. *Mitigado:* dos pg_cron horarios mantienen la BD Free despierta.

**Solución:**
```ts
// src/app/api/health/route.ts
import { NextResponse } from "next/server";
import { crearClientePublico } from "@/lib/supabase/publico";
export const dynamic = "force-dynamic";
export async function GET() {
  const t0 = Date.now();
  try {
    const { error } = await crearClientePublico().from("categorias").select("id").limit(1);
    if (error) throw error;
    return NextResponse.json({ ok: true, db: "up", ms: Date.now() - t0 });
  } catch (e) {
    return NextResponse.json({ ok: false, db: "down", error: String(e) }, { status: 503 });
  }
}
```
Monitor HTTP en UptimeRobot/Better Stack cada 5 min con alerta. *(~45 min)*

## 7.3 — Logs estructurados ⚠️ 🟠 ALTA *(sin verif.)*

**Hallazgo:** sin niveles/formato JSON/correlación. Solo 8 `console.*`. El webhook loguea anomalías con el número de pedido, pero el `catch` general no loguea nada. Un incidente de pago de hace 3 días **no es investigable** (Vercel Free retiene ~1h).

**Solución:**
```ts
// src/lib/log.ts
type Nivel = "info" | "warn" | "error";
export function log(nivel: Nivel, evento: string, datos: Record<string, unknown> = {}) {
  const linea = JSON.stringify({ ts: new Date().toISOString(), nivel, evento, ...datos });
  (nivel === "error" ? console.error : nivel === "warn" ? console.warn : console.log)(linea);
}
```
Generar un `corr` por notificación en el webhook y loguear inicio/fin/anomalías. Persistir las anomalías de pago en una tabla de auditoría. Activar Log Drain en Vercel. *(~120 min)*

## 7.4 — Backups probados ❌ 🔴 CRÍTICA *(sin verif.)*

**Hallazgo:** Supabase Free **sin backups, sin PITR, sin pg_dump programado, 0 restores probados**. Incluye pedidos, pagos y comprobantes (bucket privado). Una corrupción/DROP/ransomware = pérdida total irreversible.

**Solución (doble vía):**
```yaml
# .github/workflows/backup-db.yml — inmediato y gratis
name: Backup BD
on:
  schedule: [{ cron: "0 8 * * *" }]
  workflow_dispatch:
jobs:
  dump:
    runs-on: ubuntu-latest
    steps:
      - uses: supabase/setup-cli@v1
      - run: supabase db dump --db-url "$SUPABASE_DB_URL" -f backup-$(date +%F).sql
      - run: gpg --batch --symmetric --passphrase "$BACKUP_PASS" backup-*.sql && aws s3 cp backup-*.sql.gpg s3://saskesita-backups/
    env:
      SUPABASE_DB_URL: ${{ secrets.SUPABASE_DB_URL }}
      BACKUP_PASS: ${{ secrets.BACKUP_PASS }}
```
- Backup del bucket `comprobantes` al mismo destino cifrado.
- **Correcto:** Supabase Pro (~$25/mes) → backups diarios + PITR.
- **IMPRESCINDIBLE:** restaurar el último dump en staging una vez al mes y verificar (conteo de pedidos/pagos, login admin). Documentar la fecha del último restore exitoso. **Un backup no probado no cuenta como backup.** *(~240 min)*

## 7.5 — Runbook / onboarding ⚠️ 🟠 ALTA *(sin verif.)*

**Hallazgo:** `saskesita/README.md` es boilerplate de create-next-app intacto; el README raíz está desactualizado ("Mercado Pago pendiente de integrar"); **0 runbook de incidentes**.

**Solución:** crear `RUNBOOK-OPERACION.md` con procedimientos para: "la web está caída" (status Vercel + `/api/health` + ¿BD pausada?), "los pagos no entran" (logs/Sentry del webhook, verificar secrets, validar manual desde `/panel/validacion-pagos`), "revertir un deploy" (Vercel → Promote to Production). Reescribir el README raíz con el quickstart real (clonar → install → env → `supabase db reset` → cuentas QA → dev). *(~150 min)*

---

# FASE 8 — Performance · 40%

## 8.1 — Índices ⚠️ 🟡 MEDIA

**Hallazgo:** FKs y filtros de igualdad sí tienen índice. **Faltan:** índice en `creado_en` (se ordena en todos los listados), pg_trgm para la búsqueda `.ilike('%..%')` del catálogo (`catalogo.ts:178`), e índice para `.eq('es_preventa', true)`.

**Solución:**
```sql
-- 0017_indices_performance.sql
create index if not exists idx_pedidos_creado_en on pedidos(creado_en desc);
create index if not exists idx_productos_creado_en on productos(creado_en desc);
create index if not exists idx_movimientos_puntos_creado_en on movimientos_puntos(creado_en desc);
create index if not exists idx_pedidos_estado_creado on pedidos(estado, creado_en desc);
create extension if not exists pg_trgm;
create index if not exists idx_productos_nombre_trgm on productos using gin (nombre gin_trgm_ops);
create index if not exists idx_productos_preventa on productos(es_preventa) where es_preventa;
```
Verificar con `EXPLAIN ANALYZE` que usan Index Scan. *(~40 min)*

## 8.2 — N+1 / paginación ❌ 🟠 ALTA *(sin verif.)*

**Hallazgo:** **0 `.limit()/.range()`** en listados. El panel y la cuenta traen tablas completas con embeds anidados (`admin.ts:166`, `cuenta.ts:57`). El conteo de pedidos por cliente cruza la tabla `pedidos` entera en memoria (`reportes-admin.ts:301`). Inserciones de variantes en `for...await` (`acciones-productos.ts:187`).

**Solución:**
```ts
export async function listarPedidos(filtroEstado?: EstadoPedido, pagina = 0, porPagina = 25) {
  const supabase = await createClient();
  let q = supabase.from("pedidos").select(SELECT_PEDIDO, { count: "exact" })
    .order("creado_en", { ascending: false })
    .range(pagina * porPagina, pagina * porPagina + porPagina - 1);
  if (filtroEstado) q = q.eq("estado", filtroEstado);
  const { data, count } = await q;
  return { filas: data ?? [], total: count ?? 0 };
}
```
- Reemplazar `select('*')` por columnas explícitas en `listarProductosAdmin`.
- Conteo por cliente con embed `pedidos(count)` en vez de cruce en memoria.
- Inserciones por lote (`.insert([...])`) en `crearProducto`. *(~120 min)*

## 8.3 — Bundle ⚠️ 🔵 BAJA

**Hallazgo:** build limpio; árbol de deps mínimo (6 runtime, sin libs pesadas). Next 16/Turbopack ya no imprime KB por ruta.

**Solución:** para recuperar visibilidad:
```bash
npm i -D @next/bundle-analyzer
# ANALYZE=true npm run build
```
Sin acción sobre dependencias. *(~20 min)*

## 8.4 — Imágenes ⚠️ 🔵 BAJA

**Hallazgo:** `next/image` bien usado (priority condicional, sizes responsive). Falta AVIF (`images.formats`); `public/logo.png` pesa **660K** para 54×54. Los 3 `<img>` crudos son del panel (data-URI/URLs firmadas), justificados.

**Solución:**
```ts
// next.config.ts
images: { formats: ["image/avif", "image/webp"], remotePatterns: [/* ...existente... */] },
```
Recomprimir `logo.png` a <30K (o usar SVG). *(~25 min)*

## 8.5 — Web Vitals ⚠️ 🟡 MEDIA

**Hallazgo:** home estática + fuentes `next/font` (swap) + imágenes con dimensiones reservadas (sin CLS). Cuellos de botella: (1) INP/TTFB del panel por listados sin paginar; (2) LCP del catálogo por `ORDER BY creado_en` sin índice + `.ilike` sin trigram; (3) peso de imagen sin AVIF.

**Solución:** se resuelve cerrando 8.1 (índices), 8.2 (paginación) y 8.4 (AVIF/logo). Medir con Lighthouse/Vercel Speed Insights en prod. *(incluido en los anteriores)*

---

# ✅ Checklist accionable (orden de ejecución)

```
SPRINT 0 — HOY
[ ] Confirmar /catalogo en prod → aplicar 0015 (supabase db push) o revertir refs a stock_reservado

SPRINT 1 — CRÍTICOS
[ ] GitHub Action de pg_dump cifrado diario + bucket comprobantes
[ ] Probar y documentar un restore (fecha en RUNBOOK)
[ ] Subir a Supabase Pro (backups + PITR)
[ ] Integrar Sentry + reportar el error del webhook
[ ] Suite de integración del flujo de dinero (vitest + supabase-js)
[ ] Suite de RLS (A↔B, cliente↔admin)

SPRINT 2 — ALTOS
[ ] Tabla de auditoría inmutable + trigger + bloquear DELETE físico (soft delete)
[ ] PR template + branch protection (GitHub Pro) + flujo de PR
[ ] supabase link + db push en CI (dejar de aplicar a mano)
[ ] Paginación .range() en listados del panel y cuenta
[ ] Logs estructurados con correlación + Log Drain
[ ] E2E de dinero punta a punta en CI

SPRINT 3 — MEDIOS
[ ] Zod: env.ts + validación de fronteras
[ ] next@16.2.9 + dependabot.yml
[ ] /api/health + UptimeRobot
[ ] Migración de índices (creado_en, pg_trgm, es_preventa)
[ ] Rate limiting en checkout
[ ] CHECKs de no-negatividad y dominio (migración 0016)
[ ] RUNBOOK-OPERACION.md + reescribir README
[ ] Proyecto Supabase de staging

SPRINT 4 — BAJOS / PULIDO
[ ] Prettier + reglas ESLint duras
[ ] Refactor duplicación + typo ESTADOS_PEDID0_VACIO + magic numbers
[ ] AVIF + recomprimir logo.png
[ ] a11y con axe-core
[ ] search_path='' + leaked password protection
[ ] Tipos de BD generados (supabase gen types)
[ ] Descomponer formularios/funciones >250 líneas

QUICK WINS (cualquier momento, <30 min c/u)
[ ] next@16.2.9   [ ] log en catch del webhook   [ ] /api/health   [ ] dependabot.yml
[ ] borrar formatearPrecio dup   [ ] corregir typo   [ ] import 'server-only'
[ ] AVIF   [ ] leaked password protection   [ ] script prepare (hooks)
```

---

> **Nota de método:** las Fases 5, 7.3-7.5 y 8.2 no alcanzaron verificación adversarial por el límite de sesión; sus hallazgos están respaldados por evidencia archivo:línea pero conviene una segunda lectura. La Fase 6B (puntos 6.4-6.12) se auditó directamente. El riesgo #1 se verificó de forma independiente (dependencia commiteada en `main` + marca "NO APLICADA AÚN" en la migración); la confirmación final es abrir la URL de producción de `/catalogo`. No se implementó ningún cambio: esto es solo el diagnóstico.
