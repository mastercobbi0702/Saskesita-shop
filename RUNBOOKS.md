# Runbooks de operación — Saskesita (SRE-08)

Procedimientos paso a paso para incidentes comunes en producción. Pensados para
actuar rápido bajo presión: ejecuta de arriba a abajo y detente en cuanto el
servicio se recupere.

**Referencias rápidas**

- Health check: `https://<dominio>/api/health` → `200 {status:"ok"}` cuando la
  app habla con la base de datos; `503 {status:"degraded"}` si Supabase no
  responde.
- Hosting: Vercel · Base de datos / Auth / Storage: Supabase
  (project id `hnhregqfoosabkworvgt`).
- Status de proveedores: <https://www.vercel-status.com> ·
  <https://status.supabase.com>
- Pagos: Mercado Pago. Webhook en `POST /api/mercadopago/webhook`.
- Variables de entorno relevantes: `NEXT_PUBLIC_SUPABASE_URL`,
  `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
  `MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_WEBHOOK_SECRET`.

---

## (a) La web está caída

1. **Confirmar el alcance.** Abre `https://<dominio>/api/health`.
   - `200 {status:"ok"}` → la app y la base de datos están bien; el problema es
     de red/DNS/cliente, no del backend. Revisa DNS del dominio en Vercel.
   - `503 {status:"degraded", checks:{db:"fail"}}` → la app responde pero NO
     habla con Supabase. Continúa en el paso 3.
   - Sin respuesta / error 5xx genérico → la app no levanta. Continúa en el
     paso 2.
2. **Revisar Vercel.**
   - Vercel → proyecto → pestaña **Deployments**: ¿el último deploy está en
     `Error`/`Building` o quedó a medias?
   - Vercel → **Logs** (Runtime/Functions): busca excepciones recientes.
   - Revisa <https://www.vercel-status.com> por incidentes de plataforma.
   - Si el deploy más reciente es el culpable → ve a la sección **(c) Revertir
     un deploy**.
3. **Revisar Supabase.**
   - <https://status.supabase.com> por incidentes de plataforma.
   - Supabase → proyecto `hnhregqfoosabkworvgt` → **Database/Health**. Si el
     proyecto aparece pausado → ve a la sección **(d) Supabase pausado**.
   - Verifica que las env vars de Supabase en Vercel sigan presentes y
     correctas (una rotación de llaves sin actualizar Vercel rompe la conexión).
4. **Rollback (mitigación rápida).** Si el incidente coincide con un deploy
   reciente, promueve el último deploy verde a producción (ver sección **(c)**).
   El rollback es la primera mitigación: primero restaura servicio, luego
   investiga la causa raíz con calma.
5. **Verificar recuperación.** Vuelve a consultar `/api/health` hasta obtener
   `200 {status:"ok"}` y carga la home.

---

## (b) Los pagos no entran (pedidos no pasan a "pagado")

Síntoma típico: el cliente paga en Mercado Pago pero el pedido sigue en
`pendiente_pago`. El webhook `POST /api/mercadopago/webhook` confirma el pago
llamando a la RPC `confirmar_pago_externo`.

1. **Revisar los logs del webhook.** Vercel → **Logs**, filtra por la ruta
   `/api/mercadopago/webhook`. Busca los eventos estructurados:
   - `mp.webhook.recibido` → MP sí está llamando.
   - `mp.webhook.confirmacion_fallida` → la RPC `confirmar_pago_externo` falló;
     el webhook respondió 500 y MP reintentará. Revisa el `error` adjunto.
   - `mp.webhook.moneda_invalida` / `mp.webhook.monto_insuficiente` /
     `mp.webhook.pedido_sin_monto` → descarte intencional (responde 200, no
     reintenta). Verifica el importe/moneda del pedido contra MP.
   - `mp.webhook.excepcion` → fallo inesperado (responde 500, MP reintenta).
   - Si NO aparece ningún `mp.webhook.recibido`, MP no está alcanzando la app:
     revisa la URL del webhook configurada en el panel de Mercado Pago y que el
     dominio sea público.
2. **Verificar `MERCADOPAGO_WEBHOOK_SECRET`.** En producción el webhook es
   *fail-closed*: si el secreto no está definido, RECHAZA toda notificación
   (responde `firma invalida` 200 y no procesa el pago). En Vercel → Settings →
   Environment Variables, confirma que `MERCADOPAGO_WEBHOOK_SECRET` exista en el
   entorno Production y coincida con el secreto del panel de MP. Si lo
   cambias/agregas, **re-despliega** para que tome efecto.
   - Verifica también `MERCADOPAGO_ACCESS_TOKEN` (necesario para re-verificar el
     pago) y `SUPABASE_SERVICE_ROLE_KEY` (necesario para la RPC).
3. **Reintentar la confirmación.**
   - Vía Mercado Pago: en el panel de MP, reenvía/reintenta la notificación del
     pago afectado; el webhook la procesará de nuevo.
   - Vía panel admin: para una transferencia/pago detectado, valida el pago
     desde el panel administrativo (esto dispara la confirmación del pedido).
   - La RPC `confirmar_pago_externo` es idempotente por número de pedido +
     referencia, así que reintentar es seguro.
4. **Verificar recuperación.** Confirma que el pedido afectado pasó a `pagado`
   en el panel admin y que se generó su pago aprobado.

---

## (c) Revertir un deploy

Usar cuando un deploy reciente introdujo un fallo en producción.

1. Vercel → proyecto → pestaña **Deployments**.
2. Identifica el último deploy **verde** (Ready) anterior al que rompió: revisa
   el commit/PR de cada uno.
3. Abre ese deploy → menú **⋯** → **Promote to Production** (alias
   "Instant Rollback"). Esto re-apunta el dominio de producción a ese build sin
   necesidad de re-buildear.
4. Verifica con `/api/health` (espera `200`) y una carga de la home.
5. **Causa raíz.** El revert solo mitiga. Corrige el bug en una rama, abre PR
   (el CI debe pasar) y vuelve a desplegar hacia adelante.
6. Si el problema fue una migración de base de datos (no solo código), revertir
   el deploy NO deshace el cambio de esquema: revisa también las migraciones
   aplicadas y, si hace falta, restaura un backup (sección **(e)**).

---

## (d) Supabase pausado por inactividad

Los proyectos en plan gratuito se pausan tras un periodo de inactividad. Síntoma:
`/api/health` devuelve `503 {db:"fail"}` aunque Vercel esté sano.

1. Entra a Supabase → proyecto `hnhregqfoosabkworvgt`. Si está pausado, el
   dashboard muestra un banner con el botón **Restore**/**Resume**.
2. Pulsa **Restore project** y espera a que el estado pase a `Active` (puede
   tardar unos minutos mientras vuelve a aprovisionar la base).
3. Verifica con `/api/health` hasta obtener `200 {status:"ok"}`.
4. **Prevención.** El endpoint `/api/health` consulta la base en cada llamada;
   configurar un uptime check externo (p. ej. cada 5–10 min) que lo golpee
   mantiene el proyecto activo y a la vez sirve de monitoreo. Considera subir de
   plan si la pausa por inactividad es recurrente.

---

## (e) Restaurar un backup de la base de datos

Usar ante corrupción de datos, borrado accidental o una migración destructiva.

> Restaurar SOBREESCRIBE el estado actual de la base. Asegúrate de tener la
> autorización para hacerlo y comunica una ventana de mantenimiento.

1. **Aislar (opcional pero recomendado).** Para evitar escrituras durante la
   restauración, pon la tienda en modo mantenimiento o detén temporalmente el
   tráfico (puedes promover una página de mantenimiento en Vercel).
2. Supabase → proyecto `hnhregqfoosabkworvgt` → **Database → Backups**.
   - Selecciona el backup diario más reciente **anterior** al incidente, o usa
     **Point-in-Time Recovery (PITR)** si está habilitado para elegir el
     instante exacto previo al daño.
3. Lanza **Restore** y confirma. Espera a que termine (la base queda no
   disponible durante el proceso).
4. **Post-restauración.**
   - Verifica datos clave (pedidos recientes, inventario, configuración) en el
     panel admin.
   - Confirma `/api/health` → `200`.
   - Revisa si quedaron pagos sin confirmar entre el punto del backup y el
     incidente: reprocesa/reintenta sus webhooks (sección **(b)**).
5. **Reactivar tráfico** y comunicar el cierre del incidente.
6. Documenta causa raíz y, si la restauración perdió datos legítimos, evalúa
   habilitar PITR para reducir la ventana de pérdida en el futuro.
