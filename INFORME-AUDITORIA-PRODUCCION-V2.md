# 🔬 Informe de Auditoría de Producción (V2 — nivel senior) · Saskesita Shop

> **Fecha:** 2026-06-13 · **Metodología:** 12 especialistas senior en paralelo (multiagente), cada uno ejecutando herramientas reales y **verificando contra la base de datos de producción en vivo** (Supabase MCP, solo lectura), con verificación adversarial de hallazgos graves y panel de calificación.
> **Marcos aplicados:** OWASP Top 10 2021 · OWASP ASVS 4.0 · CWE · STRIDE · WCAG 2.2 AA · DORA · NIST SSDF/CP · CIS Benchmarks · SLSA · PCI-DSS SAQ-A · LFPDPPP / CFF (CFDI).
> **Herramientas corridas:** `madge`, `knip`, `tsc --noEmit`, `eslint`, `npm audit`, `gitleaks` (68 commits), `npm run build`, `@axe-core/cli` (en vivo), y consultas MCP `get_advisors` / `pg_policies` / `pg_get_functiondef` / `pg_trigger` / `information_schema` contra producción.
> **Alcance:** 132 archivos TS/TSX (15 579 LOC), 15 migraciones, 16 specs E2E. **125 controles evaluados.**
> **Naturaleza:** solo diagnóstico. No se modificó código ni base de datos.

---

## 🔁 Correcciones respecto al informe V1 (importante)

Esta auditoría verificó el **estado real de producción** vía MCP, no solo el repo. Dos conclusiones del V1 cambian:

| Tema | V1 decía | V2 (verificado en vivo) |
|------|----------|--------------------------|
| Migración 0015 / catálogo | 🔴 "Catálogo CAÍDO en prod (0015 sin aplicar)" | ✅ **0015 SÍ está aplicada** (`stock_reservado` existe, versión `20260613141106`). **El catálogo NO está roto.** El comentario "NO APLICADA AÚN" del archivo es deriva documental (ver `DEVOPS-02`), no el estado real. |
| Idempotencia del pago | ✅ "confirmar_pago_externo es idempotente" | ⚠️ Idempotente sí, **pero tiene un bug nuevo** (`PAY-01`): no libera `stock_reservado` → corrupción de inventario en la ruta de Mercado Pago. |

A cambio, esta auditoría más profunda **descubrió 2 problemas reales que el V1 no detectó** (`PAY-01` corrupción de inventario y `SEC-01` autenticación de correo) y añadió **compliance legal mexicano** (LFPDPPP/CFDI) que el V1 no cubría.

---

# 📊 Resumen ejecutivo

**Calificación global: D — NO APTO para producción comercial todavía.**

El núcleo técnico es de calidad genuinamente alta para un MVP: **arquitectura limpia** (cero dependencias circulares, 0 `any`, manejo de errores con `Result` types), un **motor de pagos bien diseñado** (firma HMAC en tiempo constante, precios calculados en servidor, idempotencia, anti-sobreventa con `FOR UPDATE`, aritmética `numeric`) y **RLS habilitado en las 20 tablas**. Esto, aislado, sería B+/A−.

Pero la **preparación operativa, de pruebas y de cumplimiento es deficiente**, y la verificación en vivo destapó **dos defectos concretos**: (1) el pago por Mercado Pago **corrompe el inventario** porque no libera la reserva de stock al confirmar — latente hasta que se enciendan los pagos, momento en que cada venta reduce el stock vendible de forma permanente; y (2) el registro **auto-confirma cualquier correo** sin verificar propiedad (el cutover de seguridad quedó pendiente de aplicar). A esto se suma **cero pruebas del flujo de dinero**, **cero backups probados**, **ceguera total de errores en producción** (el webhook se traga las excepciones), y **incumplimientos de LFPDPPP** (sin consentimiento del aviso de privacidad, analytics sin consentimiento previo).

Ningún punto impide *encender* el sitio hoy, pero **sí impiden cobrar dinero real de forma segura y legal**. Con el Sprint 0 + Sprint 1 resueltos (≈ 2–3 semanas de trabajo enfocado), el proyecto sube a B−/B y queda certificable.

### Scorecard por dominio

| # | Dominio | % | Nota | Estado |
|---|---------|:--:|:--:|----|
| 1 | Arquitectura y escalabilidad | 65% | B− | Sólida; deuda de tipos y validación |
| 2 | Seguridad de aplicación (OWASP) | 62% | C+ | Buen diseño; 2FA sin enrolar, sin rate limiting |
| 3 | Seguridad y modelo de datos (RLS) | 41% | D | 1 CRÍTICA auth, sin FORCE RLS, registros borrables |
| 4 | Pagos / integridad de dinero | 68% | C | Motor excelente, **pero bug de inventario en MP** |
| 5 | Estrategia de pruebas | **5%** | **F** | Cero pruebas de dinero/RLS/estado |
| 6 | DevOps / CI-CD / cadena de suministro | 44% | D | Sin staging, migraciones a mano, sin gate |
| 7 | Observabilidad y recuperación | **10%** | **F** | Sin backups, sin error tracking, sin runbooks |
| 8 | Performance | 41% | C− | Sin paginación ni índices de fecha (sin críticos) |
| 9 | Privacidad y cumplimiento (MX) | **30%** | **D−** | Sin consentimiento LFPDPPP, cookies, CFDI |
| 10 | Frontend y accesibilidad (WCAG 2.2) | 42% | D | Contraste del CTA reprueba AA |
| 11 | Calidad y mantenibilidad | 40% | C− | Base buena; falta Prettier, reglas type-aware |
| 12 | Git / SCM / proceso | 38% | D | Sin protección de rama ni escaneo de secretos en CI |

**Conteo total: 9 CRÍTICA · 22 ALTA · 38 MEDIA · 38 BAJA · 18 OK** (de 125 controles).

---

# 🚨 Top 10 de riesgos (severidad × probabilidad × impacto)

| # | Riesgo | Sev | Prob | Impacto |
|---|--------|:---:|:---:|---------|
| 1 | **`PAY-01` Pago MP no libera `stock_reservado`** → inventario fantasma | 🔴 | Alta (al activar MP) | Ventas bloqueadas con stock físico disponible; descuadre permanente |
| 2 | **`SRE-02` Sin backups probados** (Supabase Free) | 🔴 | Media | Pérdida total irreversible de pedidos/pagos/PII |
| 3 | **`SEC-01` Auto-confirmación de correo** (0011 sin aplicar) | 🔴 | Alta | Registro sin verificar propiedad; suplantación, spam, recuperación insegura |
| 4 | **`SRE-01` El webhook de pagos se traga los errores** | 🔴 | Alta | Pago cobrado en MP que nunca se confirma = contracargo invisible |
| 5 | **`QA-01/02/03` Cero pruebas de dinero / RLS** | 🔴 | Alta | Regresiones corrompen dinero, inventario o aíslan mal datos sin detección |
| 6 | **`PAY-02` Sin conciliación MP** (200 ante fallo, sin reintento) | 🟠 | Media | Dinero cobrado sin pedido cumplido; disputa |
| 7 | **`SEC-02`(app) 2FA del panel sin enrolar** (0/4 admins) | 🟠 | Media | Una credencial robada = control total (precios, pagos, PII) |
| 8 | **`SEC-03`(BD) Registros legales borrables** + sin bitácora | 🟠 | Media | Destrucción de comprobantes CFDI; incumplimiento fiscal |
| 9 | **`PRIV-01/02` Sin consentimiento LFPDPPP / cookies** | 🟠 | Alta | Sanción del INAI; analytics sin base legal |
| 10 | **`DEVOPS-01/02` Sin staging + migraciones a mano** | 🟠 | Alta | Prod no reproducible; cambios de esquema sin red |

---

# 🗓️ Plan de remediación por sprints

> **Criterio de salida:** no se pasa al siguiente sprint hasta cerrar el actual. **Apto para producción comercial = Sprint 0 + Sprint 1 + Sprint 2 cerrados.**

### Sprint 0 — HOY (defectos activos / pre-cobro) · ~5 h
| Item | Acción | min |
|---|---|:--:|
| PAY-01 | Migración 0016: `confirmar_pago_externo` libera `stock_reservado` + saneamiento de reservas colgadas | 60 |
| SEC-01 | Aplicar 0011 (quitar `trg_auto_confirmar`) + activar "Confirm email" + verificar SMTP Resend | 60 |
| SRE-01 | Reportar excepciones del webhook (Sentry + log) en vez de tragarlas | 30 |
| PAY-02 | Webhook devuelve 5xx si `confirmar_pago_externo` falla (para que MP reintente) | 60 |
| DEVOPS-02 | Corregir el header "NO APLICADA AÚN" de 0015 (deriva documental) | 10 |

### Sprint 1 — CRÍTICOS de operación y datos · ~3–4 días
| Item | Acción | min |
|---|---|:--:|
| SRE-02 | GitHub Action de `pg_dump` cifrado diario + backup del bucket + **restore probado** + Supabase Pro | 240 |
| SEC-02(app) | Habilitar TOTP en prod + enrolar 2FA en los 4 admins + guard fail-closed para staff | 60 |
| QA-01/02 | Suite de integración de dinero (crear_pedido, validar_pago, idempotencia, anti-sobreventa) | 780 |
| QA-03 | Suite de RLS / aislamiento multi-tenant (A↔B, cliente↔admin) | 420 |
| SEC-03(BD) | Bloquear DELETE físico + soft-delete + bitácora inmutable de pedidos/pagos | 120 |

### Sprint 2 — ALTOS (proceso, conciliación, cumplimiento) · ~1–2 semanas
| Item | Acción | min |
|---|---|:--:|
| DEVOPS-01 | Proyecto Supabase de staging + envs scopeadas en Vercel | 120 |
| DEVOPS-02 | `supabase link` + `db push` en CI; unificar convención de migraciones | 240 |
| DEVOPS-03/SCM-01 | Gate obligatorio en `main` (org/Pro) + PR template | 50 |
| SCM-02 | Job de `gitleaks` en CI (escaneo de secretos) | 30 |
| SRE-03/04/05 | Logging estructurado + `/api/health` + uptime monitoring + alertas | 210 |
| SRE-08 | Runbooks de incidentes (web caída, pagos, rollback, restore) | 120 |
| QA-04/07/08 | E2E de dinero + contract test del webhook + pruebas en CI | 1140 |
| PRIV-01/02 | Consentimiento del aviso en registro/checkout + bloqueo de analytics + botón "Rechazar" | 210 |
| SEC-02(BD) | `FORCE ROW LEVEL SECURITY` en tablas sensibles | 45 |

### Sprint 3 — MEDIOS · ~1 semana
Validación con Zod (ARCH-02 / DEVOPS-06) · `next@16.2.9` + Dependabot (SEC-09/DEVOPS-05) · índices `creado_en` + `pg_trgm` + paginación (PERF-01/02/05) · CHECKs de no-negatividad (SEC-04 BD) · HIBP + política de contraseñas (SEC-05) · CFDI + bitácora fiscal (FISCAL-01/02) · ARCO operativo (PRIV-04) · documentos legales vigentes (PRIV-05) · a11y restante (A11Y-02..08).

### Sprint 4 — BAJOS / pulido
Prettier + reglas ESLint type-aware (CQ-01/09) · refactor de duplicación y formularios de 560 LOC (CQ-04/05) · tipos de BD generados (ARCH-01) · AVIF + `logo.png` (PERF-04/09) · `prefers-reduced-motion` (A11Y-07) · firma de commits + CODEOWNERS (SCM-05/06) · tracing OpenTelemetry (SRE-07).

---

# ⚡ Quick wins (<30 min cada uno)

1. **Corregir el header de 0015** ("NO APLICADA AÚN" → aplicada) — elimina la deriva documental. *(10 min)*
2. **Reportar el error del webhook** en el `catch` (Sentry + `console.error` con `paymentId`). *(15 min)*
3. **`/api/health`** que verifique la conexión a Supabase. *(30 min)*
4. **Job de `gitleaks`** en `.github/workflows/secrets.yml`. *(30 min)*
5. **`next@16.2.9`** — cierra las vulnerabilidades de `postcss` sin downgrade. *(10 min)*
6. **Activar Leaked Password Protection** (HIBP) + longitud mínima 8 en Supabase Auth. *(5 min)*
7. **Botón "Rechazar" / "Solo esenciales"** en el banner de cookies. *(20 min)*
8. **AVIF** — `images.formats: ['image/avif','image/webp']` en `next.config.ts`. *(5 min)*
9. **`import 'server-only'`** en `src/lib/supabase/admin.ts`. *(5 min)*
10. **Borrar `formatearPrecio` duplicada** y el typo `ESTADOS_PEDID0_VACIO`. *(15 min)*

---
---

# 📂 Detalle por dominio

> Formato: `ID · estado/severidad · marco`. Los CRÍTICOS y ALTOS llevan hallazgo + evidencia + solución con código; los MEDIOS/BAJOS van resumidos.

---

## 1 · Arquitectura y escalabilidad — 65% (B−)

> `madge`: 0 ciclos · `tsc`: limpio · `knip`: 2 archivos/9 exports sin usar · 0 `any` reales · 112 `Result` types vs 6 `throw`.

### `ARCH-01` ⚠️ MEDIA · Clean Arch / CWE-1059 — Tipos de BD a mano y con drift
Los tipos están escritos a mano en `src/types/database.ts` (no `supabase gen types`) y **no se cablean al cliente** como genérico (`createClient<Database>` = 0 usos), así que todas las queries son *untyped* con casts manuales. **Drift real verificado en vivo:** `productos.imagenes` existe en prod (ARRAY NOT NULL) pero **falta en `ProductoRow`**.
**Solución:** `"types:db": "supabase gen types typescript --project-id hnhregqfoosabkworvgt > src/types/supabase.ts"`, tipar los clientes con `createClient<Database>(...)`, y un check de drift en CI (`supabase gen types | diff -`). *(90 min)*

### `ARCH-02` ⚠️ MEDIA · OWASP ASVS V5.1 / CWE-20 — Sin validación por esquema en fronteras
No existe Zod ni validador. Validación ad-hoc (regex en cliente, `validarProducto` manual, cast del payload del webhook). Aceptable hoy porque el camino de dinero valida en SQL, pero frágil.
**Solución:** añadir `zod`, crear `src/lib/env.ts` (valida `process.env` al boot) y esquemas en las server actions de escritura. *(120 min)*

### `ARCH-04` ⚠️ MEDIA · Atomicidad de escrituras multi-paso
`crear/actualizar producto` insertan producto + variantes + inventario en pasos no atómicos con rollback manual (el código lo admite). **Solución:** mover a una RPC SQL transaccional `actualizar_producto(payload jsonb)`. *(incluido en CQ-04)*

### Resto (BAJA/OK)
- `ARCH-03` ⚠️ Fugas de capa: ~6 queries/storage fuera de `src/lib/datos` (componentes cliente, `validacion-pagos/page.tsx`).
- `ARCH-05` ⚠️ `formatearPrecio` duplicada (`formato.ts` y `catalogo.ts`).
- `ARCH-06` ⚠️ 14 archivos >250 líneas (peores: `formulario-checkout.tsx` 569, `formulario-producto.tsx` 564).
- `ARCH-07/09/10` ✅ Estructura por dominio sana, dirección de dependencias correcta, type safety estricto excelente.

---

## 2 · Seguridad de aplicación (OWASP Top 10) — 62% (C+)

> STRIDE + recorrido A01–A10. `npm audit`: 3 MODERATE (postcss transitivo). IDOR e inyección: OK.

### `SEC-01`(app) 🟠 ALTA · A07 / CWE-287 — Sin verificación de propiedad del correo
*(Mismo hallazgo que `SEC-01` BD, abajo — clasificado CRÍTICA por el DBA, ALTA por AppSec. Adjudicación: **ALTA**, bloqueante de lanzamiento.)* El trigger `auto_confirmar_email` confirma todo registro; combinado con el correo como secreto de `obtener_pedido_publico` y canal de recuperación, eleva el riesgo de suplantación. **Solución:** ver `SEC-01` BD.

### `SEC-02`(app) 🟠 ALTA · A07 / ASVS 2.8 / CWE-308 — 2FA del panel sin enrolar
Existe toda la infraestructura 2FA (`/panel/seguridad/2fa`, `/verificar-2fa`, guard `aal2` en `proxy.ts`), **pero** en prod `[auth.mfa.totp] enroll_enabled=false` y **0 de 4 admins tienen MFA**. El guard hace *fail-open* por diseño → el panel (que valida pagos, edita precios, ve PII) está protegido **solo por contraseña**.
**Solución:** (1) habilitar TOTP en Auth de prod; (2) enrolar 2FA en los 4 admins antes de exponer el panel; (3) endurecer `necesitaSegundoFactor` a *fail-closed* cuando el usuario es staff. *(60 min)*

### `SEC-03`(app) 🟡 MEDIA · A04 / CWE-770 — Sin rate limiting de aplicación
Login/registro/recuperar/checkout/webhook sin throttle propio (se delega en límites de Supabase Auth; el checkout queda expuesto a spam y agotamiento de reservas). **Solución:** Upstash/Vercel KV `Ratelimit` por IP en checkout y formularios. *(60 min)*

### Resto
- `SEC-04` ⚠️ MEDIA — CAPTCHA Turnstile opcional, desactivado por defecto.
- `SEC-05` ⚠️ BAJA — HIBP (contraseñas filtradas) deshabilitado; longitud mínima floja. *(quick win)*
- `SEC-06` ⚠️ BAJA — leve enumeración de usuarios en registro.
- `SEC-07` ⚠️ BAJA — CSP usa `'unsafe-inline'` en `script-src` (ya hay Report-Only de ensayo hacia nonce).
- `SEC-08` ⚠️ BAJA — eventos de auth/pago no se registran (ver `SRE-03`).
- `SEC-09` ✅/BAJA — `npm audit`: 3 MODERATE (postcss vía next) → subir a `next@16.2.9`.
- `SEC-10/11` ✅ — A01 Access Control e IDOR correctos (server actions validan rol; `/confirmacion/[numero]` exige el correo como secreto); A03 inyección y A10 SSRF sin hallazgos.
- `SEC-12/13` ✅ — secretos, cookies de sesión y firma del webhook correctos; uploads validados por bucket (mime + 5 MB) server-side.

---

## 3 · Seguridad y modelo de datos / RLS (verificado en vivo) — 41% (D)

> MCP en vivo: RLS en 20/20 tablas, `search_path` fijado en las funciones, 15 migraciones aplicadas. Advisors: 14 WARN de funciones `SECURITY DEFINER` ejecutables (mitigadas por `es_admin()` interno) + 1 de HIBP.

### `SEC-01`(BD) 🔴 CRÍTICA · A07 / CWE-287 / ASVS V2.5 — Auto-confirmación de correo activa en prod *(verificado en vivo)*
El trigger `trg_auto_confirmar` (`tgenabled='O'`) fija `email_confirmed_at:=now()` en cada alta y `enable_confirmations=false`. **En prod, 6 de 7 usuarios están confirmados sin envío de correo.** La migración `0011_quitar_auto_confirmar.sql` que lo elimina **NO está aplicada** (ausente en `schema_migrations`). Cualquiera se registra con un correo ajeno sin probar propiedad. Los propios docs lo reconocen como "cutover pendiente".
**Adjudicación de severidad:** entre ALTA (AppSec) y CRÍTICA (DBA) → **bloqueante de lanzamiento**. El TOTP fuera y el correo como secreto de pedidos elevan el riesgo.
**Solución:**
```sql
-- aplicar 0011 a prod (en ventana controlada: rompe login de no-confirmados)
drop trigger if exists trg_auto_confirmar on auth.users;
drop function if exists public.auto_confirmar_email();
```
Y en el dashboard: Authentication → "Confirm email" = ON, SMTP Resend operativo. El código de `registrarse()` ya es adaptativo (redirige a `/revisa-tu-correo`), no requiere cambios. *(60 min)*

### `SEC-02`(BD) 🟠 ALTA · A01 / CWE-285 / CIS PostgreSQL 6.x — Sin `FORCE ROW LEVEL SECURITY`
Las 20 tablas tienen `relforcerowsecurity=false`. RLS no aplica al dueño ni a `service_role`; como TODAS las escrituras pasan por funciones `SECURITY DEFINER` (que corren como owner), las políticas RLS de esas tablas **nunca se evalúan** en esas rutas → un error futuro en un guard `es_admin()` no tiene red de seguridad.
**Solución:** `ALTER TABLE public.clientes FORCE ROW LEVEL SECURITY;` (y `direcciones, pedidos, pagos, comprobantes, saldos_a_favor, cuenta_puntos, movimientos_puntos`); **probar en staging** que las funciones `SECURITY DEFINER` siguen operando. *(45 min)*

### `SEC-03`(BD) 🟠 ALTA · LFPDPPP / CFF Art.30 / A09 / CWE-778 — Registros legales borrables y sin bitácora
Las políticas `*_admin_all` son `FOR ALL USING(es_admin())` → incluyen **DELETE/UPDATE sin restricción** sobre pedidos/pagos/comprobantes. Las FK `comprobantes→pagos→pedidos` son `ON DELETE CASCADE`: borrar un pedido destruye sus pagos y comprobantes CFDI. **Cero triggers** en `public` → no hay append-only ni baja lógica. `cancelar_pedido` recibe `p_motivo` pero **nunca lo persiste**.
**Solución:**
```sql
create function impedir_borrado() returns trigger language plpgsql as $$
  begin raise exception 'REGISTRO_LEGAL_INMUTABLE'; end $$;
create trigger no_delete_pedidos before delete on pedidos for each row execute function impedir_borrado();
-- idem pagos, comprobantes; + cambiar FK a ON DELETE RESTRICT; + columna eliminado_en (soft delete)
-- + tabla bitacora_pedidos(append-only) y persistir p_motivo + auth.uid() en cancelar_pedido
```
*(120 min)*

### Resto
- `SEC-04` ❌ MEDIA — sin `CHECK (monto >= 0)` en columnas monetarias ni dominio de `pagos.concepto`.
- `SEC-05` ❌ MEDIA — HIBP deshabilitado (igual que app).
- `SEC-06` ⚠️ MEDIA — `clientes.email` sin UNIQUE (cuentas duplicadas).
- `SEC-07` ⚠️ BAJA — header de 0015 engañoso (deriva documental, ver DEVOPS-02).
- `SEC-08` ✅ — funciones `SECURITY DEFINER` expuestas pero mitigadas por `es_admin()` interno.
- `SEC-09/10` ✅ — `search_path` fijado en todas; Storage (bucket privado de comprobantes) y Realtime sin exposición.

---

## 4 · Pagos / integridad de dinero — 68% (C)

> El motor es de los mejores del proyecto, pero arrastra un bug de inventario y un hueco de conciliación.

### `PAY-01` 🔴 CRÍTICA · CWE-708 / CWE-840 / A04 — El pago por MP no libera `stock_reservado` *(verificado en vivo)*
`crear_pedido` (0015, viva en prod) **reserva** stock al crear el pedido (`stock_reservado += cantidad`). `validar_pago` (transferencia) materializa bien (`stock_actual -= c` **y** `stock_reservado -= c`). **Pero la ruta del webhook llama `confirmar_pago_externo` (0008), cuyo cuerpo vivo solo hace `stock_actual -= c` y JAMÁS decrementa `stock_reservado`.** Verificado con `pg_get_functiondef` en prod y en el repo. Resultado: cada pedido pagado por MP deja la reserva colgada para siempre; el stock vendible (`stock_actual - stock_reservado`) cae de forma monótona hasta que todo da `SIN_STOCK` con producto físico disponible. **Se activa en cuanto se enciendan los pagos con Mercado Pago.**
**Solución (migración 0016):**
```sql
-- dentro del loop de renglones no preventa de confirmar_pago_externo:
update inventario
  set stock_actual = greatest(0, stock_actual - r.cantidad),
      stock_reservado = greatest(0, stock_reservado - r.cantidad),  -- <-- la línea que falta
      actualizado_en = now()
  where variante_id = r.variante_id;
-- mantener el corto-circuito 'if v_estado_pago = aprobado then return ya_aprobado' ANTES del loop
-- + saneamiento puntual: recalcular stock_reservado = Σ cantidades no-preventa de pedidos aún sin materializar
```
*(60 min)*

### `PAY-02` 🟠 ALTA · CWE-392 / A09 / DORA — Sin conciliación: MP aprueba pero la confirmación falla en silencio
El webhook hace `await admin.rpc("confirmar_pago_externo", ...)` **sin inspeccionar el resultado**, y el `catch` general devuelve **200** ante cualquier excepción → MP no reintenta, el cobro queda hecho pero el pedido nunca pasa a "pagado" y nadie se entera.
**Solución:**
```ts
const { data: r, error } = await admin.rpc('confirmar_pago_externo', { p_numero, p_referencia });
if (error || (r as any)?.ok === false) {
  console.error('[mp/webhook] confirmacion fallo', info.referencia, error ?? r);
  Sentry.captureException(error ?? new Error('confirmacion fallo'), { extra: { ref: info.referencia } });
  return new Response('retry', { status: 500 }); // MP reintenta
}
```
Además: tabla `mp_eventos_webhook` para conciliación + cron diario que detecte pagos MP aprobados con pedido sin pagar > 1 h. *(90 min)*

### Resto
- `PAY-03` ⚠️ MEDIA — el webhook no valida la antigüedad del `ts` de la firma (anti-replay temporal).
- `PAY-04` ⚠️ MEDIA — `confirmar_pago_externo` elige el pago "latest-by-creado_en"; revisar para preventa con varios pagos.
- `PAY-09` ⚠️ BAJA — máquina de estados sin guardas de transición explícitas.
- `PAY-05/06/07/08/10/11` ✅ — **idempotencia** correcta, **precios en servidor**, aritmética `numeric`, anti-sobreventa con `FOR UPDATE`, reposición de stock en cancelación, alcance PCI-DSS SAQ-A correcto (MP maneja la tarjeta).

---

## 5 · Estrategia de pruebas — 5% (F)

> Sin runner unit; 142 E2E **no-mutantes** y **excluidos de CI**. Cobertura del flujo crítico ≈ 0%. *(QA-01/02/04/07/08 confirmados por verificación adversarial; QA-05 ajustado a MEDIA.)*

### `QA-01` 🔴 CRÍTICA — Lógica de dinero sin pruebas *(verif. CONFIRMADO)*
~1 229 líneas de SQL de dinero (subtotal, envío, anticipo, saldo, `a_pagar_hoy`, estados) con 0% de cobertura. Un cambio de redondeo/umbral pasaría CI y llegaría a prod.
**Solución:** Vitest + `supabase-js` contra BD efímera, invocando las RPCs reales con seed por `service_role`. *(480 min)*

### `QA-02` 🔴 CRÍTICA — `validar_pago`/idempotencia/anti-sobreventa sin pruebas *(verif. CONFIRMADO)*
**Solución:** tests de idempotencia (aprobar 2× = descuento 1×), método (`mercadopago` → error), y anti-sobreventa concurrente (`Promise.allSettled` de 2 `validar_pago` con stock=1 → exactamente 1 aprueba). *(300 min)*

### `QA-03` 🔴 CRÍTICA · A01 / CWE-639 / LFPDPPP — Sin pruebas de RLS / aislamiento
Cero tests verifican que A no ve datos de B ni que un cliente recibe `NO_AUTORIZADO` en RPCs admin. Una regresión de RLS filtra PII sin detección.
**Solución:** `tests/integracion/rls.test.ts` con `anonClient`, `clienteA`, `clienteB`, `admin`; matriz tabla por tabla (pedidos, direcciones, puntos, saldo, comprobantes) + RPCs admin desde rol cliente. *(420 min)*

### `QA-04/07/08/10` 🟠 ALTA
- `QA-04` — sin E2E de dinero punta a punta (checkout→pedido→pago→confirmación; preventa completa). *(540 min)*
- `QA-07` — sin contract test del webhook MP (firma, moneda, monto, idempotencia, malformados). *(300 min)*
- `QA-08` — pruebas **excluidas de CI**; ningún test funcional es gate de despliegue. *(300 min)*
- `QA-10` — sin pruebas de máquina de estados (cancelación/reposición, vencimiento, liberación de reservas). *(360 min)*

### `QA-05` ⚠️ MEDIA *(verif. ajustó ALTA→MEDIA)* — `retries:2` y monkeypatch `networkidle` enmascaran flakies; suite contra prod sin aislamiento. `QA-06/09` ❌ MEDIA — sin a11y automatizada ni cobertura/mutation.

---

## 6 · DevOps / CI-CD / cadena de suministro — 44% (D)

> DORA: deploy auto desde `main`; sin gate; migraciones a mano. `gitleaks`: historial limpio (0 leaks/68 commits).

### `DEVOPS-01` 🔴 CRÍTICA · DORA / NIST SSDF PO.5 — Sin entorno de staging *(verificado en vivo)*
MCP confirma **un solo proyecto** Supabase (= producción). Las Previews de Vercel no tienen BD aislada → tocan datos reales o quedan sin BD. Experimentar con migraciones/RLS = riesgo directo a prod.
**Solución:** crear `saskesita-staging` (Free) con migraciones + seed, y scopear envs en Vercel (`preview`=staging, `production`=prod), verificando que ninguna var de prod esté marcada para Preview. *(120 min)*

### `DEVOPS-02` 🟠 ALTA · DORA / SLSA L1 — Migraciones a mano y deriva de esquema
Se aplican a mano (MCP/dashboard), no por CI. **Dos convenciones de nombres divergentes**: el repo usa `0001..0015`, prod usa timestamps (`20260609..20260613`). `0015` dice "NO APLICADA AÚN" estando aplicada.
**Solución:** job de CI con `supabase link` + `db push` en merge a `main`; unificar convención (`supabase migration repair`); corregir el header de 0015; job que falle ante `supabase db diff`. *(240 min)*

### `DEVOPS-03` 🟠 ALTA · DORA / SLSA L2 — Sin gate obligatorio para mergear a `main`
CI corre pero no es obligatorio (repo Free → sin branch protection). El único control es el hook local saltable.
**Solución:** migrar a org GitHub (branch protection gratis en repos privados de org) o Pro; require PR + status check. *(30 min)*

### Resto (MEDIA)
`DEVOPS-04` cobertura de CI (sin audit/test/SAST/SBOM) · `DEVOPS-05` cadena de suministro (3 vulns, sin Dependabot) · `DEVOPS-06` env sin validar al arranque · `DEVOPS-07` gestión/rotación de secretos · `DEVOPS-09` rollback de código OK, de esquema ausente. `DEVOPS-08` ✅ historial sin secretos.

---

## 7 · Observabilidad y recuperación — 10% (F)

### `SRE-01` 🔴 CRÍTICA · CWE-390/391 / A09 — El webhook se traga los errores
`catch { return 200 'error' }` sin registrar nada; `verificarPago()` devuelve `null` en silencio. Un pago aprobado por MP que la app no confirma es **100% invisible**. **Solución:** Sentry (`@sentry/nextjs` + `instrumentation.ts`) + `captureException` antes del 200 + loguear caminos de retorno temprano. *(90 min)*

### `SRE-02` 🔴 CRÍTICA · NIST CP-9/10 / ISO 22301 / DORA Art.12 / LFPDPPP Art.19 — Sin backups probados
Supabase Free: sin backups automáticos, sin PITR, sin `pg_dump`, **0 restores probados**. Un DROP/corrupción = pérdida total. **Solución:** GitHub Action de `pg_dump` cifrado diario + backup del bucket; subir a Supabase Pro (PITR); **restaurar mensualmente en staging** y documentar RPO=24h/RTO=4h. *(240 min)*

### `SRE-03/04/05/08` 🟠 ALTA
- `SRE-03` — logging crudo (8 `console.*`), sin estructura/correlación; retención ~1 h. **Solución:** `src/lib/log.ts` JSON + `x-request-id` en `proxy.ts` + log drain. *(120 min)*
- `SRE-04` — sin `/api/health`. **Solución:** route que valide la BD (`force-dynamic`). *(30 min)*
- `SRE-05` — sin uptime monitoring ni alertas. **Solución:** Better Stack/UptimeRobot a `/api/health` + alertas de Sentry. *(60 min)*
- `SRE-08` — sin runbooks. **Solución:** `RUNBOOKS.md` (web caída, pagos, rollback, Supabase pausado, restore). *(120 min)*

### Resto
`SRE-06` ❌ MEDIA SLOs/error budget · `SRE-10` ⚠️ MEDIA monitoreo de jobs `pg_cron` · `SRE-07` ❌ BAJA tracing · `SRE-09` ⚠️ BAJA onboarding (README boilerplate).

---

## 8 · Performance — 41% (C−)

> Build limpio; árbol de deps mínimo (6 runtime). Sin críticos; todo degrada al crecer.

- `PERF-01` ❌ MEDIA — búsqueda `ilike '%q%'` sin índice trigram. **Fix:** `create extension pg_trgm; create index ... using gin(nombre gin_trgm_ops);`
- `PERF-02` ❌ MEDIA — **paginación ausente en todos los listados** (sin `.limit/.range`). **Fix:** `.range()` + `count:'exact'`. *(120 min)*
- `PERF-05` ❌ BAJA — sin índice en `creado_en` (sort en memoria en cada listado). **Fix:** `idx_pedidos_creado_en`, `idx_pedidos_estado_creado`, etc.
- `PERF-03` ⚠️ — `/producto/[slug]` sin `generateStaticParams` (SSG/ISR).
- `PERF-04` ⚠️ — AVIF deshabilitado · `PERF-09` ⚠️ `logo.png` 660K.
- `PERF-06` ⚠️ — conteo de pedidos por cliente cruzado en memoria.
- `PERF-07/10` ⚠️ BAJA — 6 índices sin uso; políticas RLS permisivas duplicadas (doble evaluación por query).
- `PERF-08` ✅ — bundle del cliente Supabase razonable.

**3 cuellos de botella:** (1) listados sin paginar → TTFB del panel; (2) catálogo `ilike`+`order` sin índice → LCP en frío; (3) imágenes sin AVIF.

---

## 9 · Privacidad y cumplimiento (México) — 30% (D−)

### `PRIV-01` 🟠 ALTA · LFPDPPP art. 8 y 16 — Sin consentimiento del aviso al recabar datos
Ni registro ni checkout presentan el aviso ni capturan aceptación; se recaban nombre/email/teléfono/dirección sin ponerlo a disposición "al momento" (art. 16-17).
**Solución:** checkbox obligatorio no premarcado con enlace al aviso (registro) y leyenda en checkout; persistir `acepto_aviso_en` + `version_aviso` para la carga de la prueba (art. 12 Reglamento). *(90 min)*

### `PRIV-02` 🟠 ALTA · LFPDPPP art. 16 fr. V / ePrivacy — Cookies y analytics sin consentimiento previo
`<Analytics />` se carga incondicionalmente en `layout.tsx:73` **antes** de consentir; el banner solo tiene "Aceptar" (sin "Rechazar"/"Configurar") y no controla el disparo de analytics → consentimiento cosmético.
**Solución:** montar `<Analytics />` solo tras consentimiento (componente cliente que lee el estado del banner / `beforeSend`); añadir botón "Solo esenciales". *(120 min)*

### Resto
- `PRIV-03` ⚠️ MEDIA — el aviso no enumera todas las transferencias/encargados (MP, Resend, Vercel, Supabase, Cloudflare) (art. 16).
- `PRIV-04` ⚠️ MEDIA — sin mecanismo operativo de derechos ARCO/revocación.
- `FISCAL-01` ❌ MEDIA — emisión/conservación de CFDI no resuelta.
- `FISCAL-02` ❌ MEDIA — conservación/no-borrado de registros de venta (liga con `SEC-03` BD).
- `PRIV-05` ⚠️ MEDIA — documentos legales en borrador/no vigentes.
- `PRIV-06` ❌ BAJA — sin verificación de edad/menores · `PRIV-08` ⚠️ BAJA — opt-out de comunicaciones comerciales.
- `PRIV-07` ✅ — aislamiento de PII por RLS y bucket privado de comprobantes.

---

## 10 · Frontend y accesibilidad (WCAG 2.2 AA) — 42% (D)

> `axe-core/cli` en vivo sobre `/`, `/catalogo`, `/checkout`.

### `A11Y-01` 🔴 CRÍTICA · WCAG 2.2 SC 1.4.3 — Contraste del CTA reprueba AA
El botón primario (`bg-rosa-vivo #E484A8` + texto blanco) tiene **2.57:1** (mínimo 4.5:1). `axe` lo confirmó en "Confirmar pedido" e "Ir a pagar". `text-rosa-vivo` y `text-dorado-osc` como texto también reprueban (2.48–3.23). 16–18 ocurrencias por página.
**Solución:** oscurecer tokens en `globals.css` → `--rosa-vivo:#C2487A` (~4.6:1 con blanco), `--dorado-osc:#8A6D34` (~4.6:1 sobre crema); reservar el rosa pastel solo para fondos sin texto. Re-verificar con `axe` hasta 0 violaciones. *(90 min)*

### `A11Y-02` 🟠 ALTA · WCAG 2.1.1 / 4.1.2 — Grupos de radio custom sin patrón de teclado
`role='radiogroup'` con `<button role='radio'>` pero **sin roving tabindex ni flechas** (paquetería, método de pago, talla/color). Engaña al lector de pantalla.
**Solución:** reemplazar por `<input type=radio>` nativos ocultos (`peer sr-only`) + `<label>` (traen navegación con flechas gratis), preferentemente en checkout. *(120 min)*

### Resto (MEDIA/BAJA)
`A11Y-03` target size 24px · `A11Y-04` destino del skip-link · `A11Y-05` orden de encabezados · `A11Y-06` enlaces distinguibles sin color · `A11Y-08` títulos de página únicos · `A11Y-07` `prefers-reduced-motion` · `A11Y-09` rol del banner de cookies · `UX-02` warnings de hidratación. ✅ `UX-01` estados de carga/doble-envío y `A11Y-10` alt de imágenes.

---

## 11 · Calidad y mantenibilidad — 40% (C−)

### `CQ-02` 🟠 ALTA — Sin tests unitarios de lógica de negocio
*(Coordina con QA.)* **Solución:** Vitest para funciones puras (`formato.ts`, `envios.ts puedeTransicionar`, `validarProducto`, cálculo de anticipo/saldo) + paso en CI; meta 60% en `src/lib`. *(720 min)*

### Resto
- `CQ-01` ⚠️ MEDIA — faltan reglas type-aware (`no-floating-promises`, `no-misused-promises`).
- `CQ-03` ❌ MEDIA — deriva documental (header de 0015) *(quick win)*.
- `CQ-04` ⚠️ MEDIA — dos formularios cliente de ~560 LOC ("useState soup").
- `CQ-05` ⚠️ BAJA — `formatearPrecio` duplicada; bloque variante+inventario copiado.
- `CQ-06` magic numbers · `CQ-07` código muerto (`proximamente.tsx`) · `CQ-08` `generarSlug` async sin await · `CQ-09` sin Prettier · `CQ-10` `exhaustive-deps` como warning.

---

## 12 · Git / SCM / proceso — 38% (D)

### `SCM-01` 🟠 ALTA · OWASP SCVS V2 / SLSA — Sin protección server-side de `main`
`gh api .../branches/main/protection` → 403 (Free). Vercel despliega prod desde `main` → push directo/force-push de código roto va a prod. **0 PRs** en la historia. **Solución:** migrar a org GitHub (protección gratis) o Pro; ruleset: require PR + status check + no force-push. *(20 min)*

### `SCM-02` 🟠 ALTA · OWASP SCVS V6 / CWE-798 — Sin escaneo de secretos en CI
Historial limpio hoy (gitleaks), pero nada impide el próximo commit con un `SERVICE_ROLE_KEY`. **Solución:** job `gitleaks-action` en CI + `gitleaks protect --staged` en pre-commit. *(30 min)*

### Resto
`SCM-03` ⚠️ MEDIA — hook pre-push saltable/no auto-instalable · `SCM-05` ❌ — sin firma de commits · `SCM-04` ⚠️ BAJA — Conventional Commits inconsistente · `SCM-06` ❌ — sin CODEOWNERS/PR template/LICENSE/SECURITY.md. ✅ `SCM-07/08` — `.gitignore` correcto y **0 secretos en todo el historial**.

---

# 🧪 Nota de metodología y limitaciones

- **Verificación en vivo:** los hallazgos de BD, pagos, DevOps y observabilidad se contrastaron contra producción vía Supabase MCP (solo lectura): `get_advisors`, `pg_policies`, `pg_get_functiondef`, `pg_trigger`, `information_schema`, `list_migrations`, `list_projects`. Esto permitió detectar `PAY-01`, `SEC-01` y la **refutación del falso bloqueante del V1** (0015 sí aplicada).
- **Verificación adversarial:** las pruebas (`QA-01/02/04/05/07/08`) fueron confirmadas por verificadores independientes con doble lente (explotabilidad + impacto). El resto de verificaciones de CRÍTICOS/ALTOS **no llegó a ejecutarse por agotamiento del límite de sesión de la cuenta**; sus hallazgos se sostienen en evidencia `archivo:línea` y consultas MCP citadas, y los dos más consecuentes (`PAY-01`, `SEC-01`) fueron **re-verificados manualmente** contra el repo y la BD.
- **Sin cambios:** no se editó código ni base de datos. Todas las soluciones propuestas requieren tu aprobación e implementación.
- Este informe (V2) **supersede** a `INFORME-AUDITORIA-PRODUCCION.md` (V1), que se conserva para trazabilidad.
