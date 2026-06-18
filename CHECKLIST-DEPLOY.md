# ✅ Checklist final de despliegue a producción · Saskesita

> Ejecuta las fases **en orden**: hay dependencias (p. ej. activar "Confirm email" ANTES de aplicar `0011`, y respaldar ANTES de migrar).
> Leyenda: 🔴 bloqueante para cobrar dinero · 🟠 importante · 🔵 recomendable.
> Rama con todo el código: `fix/auditoria-v2` (PR #1). Proyecto Supabase prod: `hnhregqfoosabkworvgt`.

---

## 📍 ESTADO ACTUAL (17-jun-2026) — leer primero

La mayor parte de este checklist **ya está hecha**. Resumen real:

- ✅ **Fase 0 (backup):** GitHub Action diaria cifrada (`.github/workflows/backup-db.yml`) en verde + artefacto guardado.
- ✅ **Fase 1 (migraciones):** `0011` ya estaba aplicado (cutover correo, It.30). **`0016`→`0021` + saneamiento aplicadas y verificadas en prod** (esta sesión, vía MCP). + revoke de `impedir_borrado`.
- ✅ **Fase 2 (Auth):** SMTP Resend + confirmación de correo **ya configurados y probados** (It.30). Limpieza de admins: queda **1** (`saskesiita@gmail.com`), no 4. **Pendiente menor:** activar **2FA TOTP** + **Leaked Password** (toggles) y enrolar 2FA tras el deploy.
- ✅ **Fase 3 (env Vercel):** `NEXT_PUBLIC_SUPABASE_URL/ANON_KEY/SITE_URL` + **Auth URL Config** + **dominio `saskesitashop.com.mx`** + **Resend** ya configurados. **Pendiente (NO bloquea):** credenciales **Mercado Pago** + `SUPABASE_SERVICE_ROLE_KEY` + webhook. El checkout **oculta MP** si no hay token (fix de esta sesión), así que se puede lanzar con métodos manuales.
- ⏳ **Fase 5 (deploy):** falta **merge del PR #1 → main**.
- ⏳ **Fase 6:** verificación post-deploy.
- ⏳ **Fase 4 (Pro / branch protection / uptime):** pendiente, no bloquea el lanzamiento.

> En resumen: **a un merge del deploy.** Lo de Mercado Pago y Supabase Pro es post-lanzamiento.

---

## FASE 0 — Respaldo antes de tocar nada 🔴

- [ ] **Backup manual de la BD de prod** (red de seguridad para revertir migraciones):
  ```bash
  # Necesitas la connection string de prod (Supabase → Settings → Database → Connection string)
  supabase db dump --db-url "postgresql://postgres:[PASSWORD]@db.hnhregqfoosabkworvgt.supabase.co:5432/postgres" -f backup-pre-deploy-$(date +%F).sql
  # Guárdalo fuera del repo (no lo subas a git).
  ```
- [ ] **Backup del Storage de comprobantes** (bucket privado `comprobantes`): descárgalo desde el dashboard de Supabase → Storage, o con la API.

---

## FASE 1 — Aplicar migraciones a prod 🔴

> Aplica **en este orden exacto**. Son idempotentes. Hazlo desde el **SQL Editor** de Supabase (o `supabase db push` si tienes el repo linkeado y la historia sincronizada). Cada archivo está en `saskesita/supabase/migrations/`.
> Recomendado: probar primero en un proyecto de staging (Fase 4) si lo creas; si no, ten el backup de la Fase 0 a mano.

- [ ] **`0011_quitar_auto_confirmar.sql`** — ⚠️ **solo DESPUÉS de la Fase 2 (Confirm email + SMTP)**. Quita el trigger que auto-confirma correos (SEC-01). Si lo aplicas antes de tener SMTP, los registros nuevos no podrán confirmar y quedarán sin poder iniciar sesión.
- [ ] **`0016_corregir_reserva_stock.sql`** 🔴 — corrige el bug PAY-01 (el pago por Mercado Pago libera la reserva de stock).
- [ ] **Saneamiento de reservas colgadas** — *solo si Mercado Pago YA estuvo procesando pagos en vivo antes de este fix*. Si MP aún no se ha activado, **omite este paso**. Si sí: descomenta y ejecuta el bloque `do $$ ... $$` del final de `0016` (recalcula `stock_reservado`), en una ventana sin checkouts en curso.
- [ ] **`0017_integridad_y_auditoria.sql`** 🟠 — constraints de no-negatividad, soft-delete + inmutabilidad de pedidos/pagos/comprobantes, bitácora de auditoría y `FORCE RLS`.
  - ✅ **Validado:** corrí toda la suite (55 pruebas) con `0017` aplicada y `FORCE RLS` no rompe el checkout/pagos (los dueños `postgres`/`service_role` tienen `BYPASSRLS`, igual que en prod).
  - ⚠️ El CHECK `stock_reservado <= stock_actual` falla si hay datos que ya lo violan → corre el saneamiento de `0016` antes (paso anterior) si aplica.
- [ ] **`0018_indices_performance.sql`** 🔵 — índices (`creado_en`, `pg_trgm`, `es_preventa`).
- [ ] **`0019_conciliacion_pagos.sql`** 🟠 — tabla `mp_eventos_webhook` + `pagos_mp_sin_confirmar()`.
- [ ] **`0020_rate_limit.sql`** 🟠 — tabla `rate_limits` + `consumir_rate_limit()`.
- [ ] **`0021_endurecimiento.sql`** 🔵 — endurece `es_admin()` con `search_path=''` (6.2).
- [ ] **Verificar** post-migración (SQL Editor):
  ```sql
  select count(*) from pg_trigger where tgname='trg_auto_confirmar';            -- debe ser 0 (0011)
  select pg_get_functiondef('public.confirmar_pago_externo(text,text)'::regprocedure) ilike '%stock_reservado%';  -- true (0016)
  select to_regclass('public.mp_eventos_webhook'), to_regclass('public.rate_limits'); -- no null (0019/0020)
  ```

---

## FASE 2 — Configuración de Supabase Auth (dashboard) 🔴

- [ ] **SMTP** — Authentication → Settings → SMTP: conectar **Resend** (host, puerto, usuario, `RESEND_API_KEY`). Sin esto, ni la confirmación de correo ni la recuperación de contraseña funcionan.
- [ ] **Confirm email = ON** — Authentication → Providers → Email → "Confirm email". (Habilita la confirmación real; junto con `0011` cierra SEC-01.)
- [ ] **Probar un registro real**: crea una cuenta de prueba y confirma que llega el correo y que el login exige confirmación.
- [ ] **2FA del panel (SEC-02)** — Authentication → MFA → habilitar **TOTP**; luego **enrolar 2FA en las 4 cuentas admin** desde `/panel/seguridad/2fa` (cada admin con su app de autenticación).
- [ ] **Leaked Password Protection = ON** (HIBP) + **longitud mínima 8** — Authentication → Policies/Password.

---

## FASE 3 — Variables de entorno en Vercel 🔴

- [ ] Confirmar/definir en Vercel (Settings → Environment Variables, marcar **Production**):
  - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
  - `MERCADOPAGO_ACCESS_TOKEN`, `NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY`, **`MERCADOPAGO_WEBHOOK_SECRET`** (🔴 obligatorio para que el webhook valide firma)
  - `RESEND_API_KEY`, `EMAIL_FROM`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`
- [ ] En **Mercado Pago** (panel del developer): configurar la URL del webhook → `https://<tu-dominio>/api/mercadopago/webhook` y copiar su **secret** a `MERCADOPAGO_WEBHOOK_SECRET`.

---

## FASE 4 — Infraestructura y proceso 🟠

- [ ] **Supabase Pro** (~$25/mes) 🔴 — habilita backups diarios + PITR. Imprescindible antes de cobrar dinero real.
- [ ] **Backup automatizado + restore probado (SRE-02)** 🔴 — además de Pro, configurar el GitHub Action de `pg_dump` (plantilla en el informe) con secrets `SUPABASE_DB_URL` y `BACKUP_PASS`; y **restaurar el dump una vez en staging** para confirmar que sirve. Documentar la fecha del último restore.
- [ ] **Protección de la rama `main` (SCM-01)** 🟠 — requiere repo en **org de GitHub** o **GitHub Pro**. Activar ruleset: *Require PR before merging* + *Require status check "Build, tipos y lint"* + sin force-push.
- [ ] **Monitor de uptime (SRE-05)** 🟠 — alta gratuita en UptimeRobot/Better Stack apuntando a `https://<dominio>/api/health` cada 1–3 min con alerta por email/WhatsApp. (Mantiene viva la BD y avisa de caídas.)
- [ ] **Entorno de staging (DEVOPS-01)** 🔵 — crear 2º proyecto Supabase `saskesita-staging`, aplicar migraciones + seed, y en Vercel marcar sus llaves SOLO para "Preview". (Si lo creas, pásame el `project-ref` y cableo los E2E de dinero contra staging en CI.)
- [ ] **Dependabot** — ya está el `.github/dependabot.yml`; verifica que Dependabot esté **activado** en Settings → Code security.

---

## FASE 5 — Desplegar el código 🔴

> Hazlo **después** de las migraciones (Fase 1): el código nuevo degrada con gracia si una migración falta (el webhook no rompe, el rate-limit falla-abierto), pero los arreglos solo quedan activos con su migración aplicada.

- [ ] Revisar el **PR #1** (`fix/auditoria-v2`) y que el **CI esté verde** (lint, tipos, build, pruebas unit+contract; y el workflow `pruebas-bd` si lo activas).
- [ ] **Merge a `main`** → Vercel despliega Producción automáticamente.
- [ ] Confirmar el deploy en Vercel (estado READY).

---

## FASE 6 — Verificación post-deploy 🔴

- [ ] **Catálogo** carga: `https://<dominio>/catalogo` (sin errores).
- [ ] **Health**: `https://<dominio>/api/health` responde `{"status":"ok"}` (200).
- [ ] **Headers de seguridad**: `curl -sI https://<dominio> | grep -iE "strict-transport|content-security|x-frame|x-content-type"` → presentes.
- [ ] **Registro real**: crear cuenta → llega correo de confirmación → login funciona.
- [ ] **Compra de prueba (transferencia)**: hacer un pedido, verque aparezca en `/panel/validacion-pagos` y poder aprobarlo (con 2FA activo).
- [ ] **Pago Mercado Pago de prueba** (sandbox o monto bajo): confirmar que el pedido pasa a `pagado`, que el **stock baja y la reserva se libera**, y que aparece un registro en `mp_eventos_webhook`.
- [ ] **Rollback listo**: saber que ante un fallo → Vercel → Deployments → último estable → *Promote to Production* (ver `RUNBOOKS.md`).

---

## FASE 7 — Pendientes de terceros / contenido 🔵 (no bloquean el deploy)

- [ ] **Sentry** — cuando @sentry/nextjs soporte Next 16: instalar, crear `instrumentation.ts`, añadir `Sentry.captureException` en el webhook y los error boundaries, y poner tu `SENTRY_DSN` en Vercel. (Mientras tanto, los logs estructurados + `x-request-id` viven en los logs de Vercel.)
- [ ] **CFDI / facturación (FISCAL-01)** — integración con tu PAC/SAT para emitir y conservar comprobantes fiscales. Requiere tus datos fiscales y un proveedor.
- [ ] **Textos legales vigentes (PRIV-05)** — que una persona redacte/apruebe el Aviso de Privacidad (con todas las transferencias: MP, Resend, Vercel, Supabase, Cloudflare), Términos y Política de devoluciones, y sacarlos de borrador.
- [ ] **Derechos ARCO (PRIV-04)** — definir el canal operativo (correo/formulario) para solicitudes de acceso/rectificación/cancelación/oposición y documentarlo en el aviso.

---

## Orden mínimo recomendado (resumen)

```
0) Backup de prod (DB + Storage)
1) Dashboard Auth: SMTP Resend + Confirm email ON + 2FA + HIBP
2) Migraciones: 0011 → 0016 (+saneamiento si MP estuvo vivo) → 0017 → 0018 → 0019 → 0020 → 0021
3) Vercel: variables (incl. MERCADOPAGO_WEBHOOK_SECRET) + webhook MP configurado
4) Supabase Pro + backup probado + uptime + branch protection
5) Merge PR #1 → deploy
6) Verificación post-deploy (catálogo, health, registro, compra, pago MP)
```

> **Bloqueantes reales para cobrar dinero (🔴):** backup probado + Supabase Pro, cutover de correo (0011 + Confirm email), `MERCADOPAGO_WEBHOOK_SECRET`, aplicar `0016` (PAY-01) y verificar el flujo de pago completo.
