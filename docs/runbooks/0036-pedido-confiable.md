# Fase 3 · Pedido confiable en producción: expand 0036, tienda nueva, encendido y cierre 0037

Este runbook lo ejecuta **la usuaria**, paso por paso. Ningún agente toca producción. Todo el SQL se corre en el SQL Editor de producción (Supabase → SQL Editor → New query). Lo marcado **solo lectura** es un SELECT y no cambia nada; lo demás sí cambia producción y va siempre después de su respaldo.

Orden (spec pedido confiable §11): **0** preparar → **1** aplicar la 0036 → **2** Vault y job de avisos → **3** tipos → **4** desplegar la tienda nueva → **5** encender → **6** anunciar enlaces y QA → **7** observar 48–72 h → **8** cierre 0037. El **Paso 9** (PR de limpieza) y el encendido de **Mercado Pago** van después y no son parte de este runbook (el de Mercado Pago está en el Anexo H y en el Anexo J).

Los Pasos 1 a 5 van **el mismo día**, en horario sin pedidos. Los Pasos 4 y 5 (desplegar y encender) van **uno detrás del otro, sin pausas**: lee «Ventana sin correo de confirmación» en el Paso 4.

## Antes de empezar: lo que tiene que estar listo

Nada de esto bloquea el código; bloquea el encendido (`0036_activar.sql` aborta si falta).

| Pendiente | Quién | Dónde se revisa |
|---|---|---|
| Datos del proveedor: nombre comercial único, tipo de persona, titular o razón social, RFC, domicilio para reclamaciones (distinto de la casa), teléfono y correo; el correo y el WhatsApp de Configuración → Contacto, iguales a los del proveedor | Dueña | Paso 5 (`proveedor` y `contacto_proveedor`) |
| Correo de la tienda para avisos (D5) | Dueña | Paso 5 (`correos_tienda`) |
| Montos de envío desde 4 piezas por paquetería | Dueña | Paso 5 (`tarifas_envio_desde_4`) |
| Tiempos de entrega N–M por paquetería y el texto de Acapulco | Dueña | Paso 5 (`tiempos_entrega`) |
| CLABE real, titular y banco | Dueña | Paso 5 (`datos_bancarios`) |
| Fecha estimada de cada preventa activa; país de origen de cada producto activo (desde B2 también bloquea) | Dueña, en Productos | Paso 5 (`preventas_sin_fecha` y `productos_sin_pais`) |
| Textos legales revisados por el abogado, con número de versión y fecha, sin corchetes; Aviso de privacidad actualizado, con «Vigente desde el {la fecha que citan los Términos en la cláusula 15.1}», sin corchetes y sin la línea de copias de seguridad (migración 0050) | Abogado y dueña | Paso 5 (`terminos` y Aviso de privacidad (`aviso_privacidad`)) |
| Días inhábiles oficiales cargados al menos 180 días adelante (la base trae hasta el 25 de diciembre de 2028; los plazos en días hábiles los saltan) | Usuaria | Paso 5 (`festivos`); el SQL para cargar un año nuevo está en `docs/runbooks/antes-de-encender.md`, «Días inhábiles del año siguiente» |
| Confirmación del contador: la tienda no emite factura | Dueña | No bloquea |
| Resend con dominio verificado, DMARC y revisión de «Confirm email» en Auth | Usuaria | Paso 5 (pruebas de correo) |
| `CRON_SECRET` y `SK_SECRETO_ENLACES` en Vercel (Production); Preview sin claves de producción | Usuaria | Paso 0.3 |
| Respaldo con datos y archivos (GitHub Actions o manual) | Usuaria | Paso 0.1 |
| 2FA de la administradora y TOTP de la auxiliar que revise comprobantes | Usuaria y dueña | Paso 8 |

## Paso 0 · Preparación (sin tocar producción)

### 0.1 Respaldo (obligatorio; el plan Free no guarda respaldos)

> **Mientras el repositorio sea público, la Opción A no sirve:** el respaldo automático solo guarda el esquema (sin datos ni archivos), para no publicar datos de la tienda como artefactos (decisión del 2026-12-08). Usa la **Opción B**. Al volver privado el repositorio, se restauran `.github/workflows/backup-db.yml` y `saskesita/tests/unit/respaldo-workflow.test.ts` desde el commit `f99085b` y la Opción A vuelve a valer.

**Opción A · GitHub Actions.** En Actions → «Backup BD» → la corrida más reciente, verde y de hoy: debe traer el artefacto `backup-db-<n>` (BD, con `backup-AAAA-MM-DD-data.sql.gpg` de más de 2 KB) y `backup-archivos-<n>` (comprobantes y reembolsos). Descárgalos y guárdalos fuera de GitHub.

**Opción B · Manual, desde tu computadora** (mientras Actions no corra). En una carpeta **fuera** del repositorio:

```bash
mkdir -p ~/respaldos/0036 && cd ~/respaldos/0036
read -s SUPABASE_DB_URL        # Supabase → Settings → Database → Connection string (URI); Enter
supabase db dump --db-url "$SUPABASE_DB_URL" --role-only -f roles.sql
supabase db dump --db-url "$SUPABASE_DB_URL" -f schema.sql
supabase db dump --db-url "$SUPABASE_DB_URL" --data-only --use-copy -f data.sql
ls -lh roles.sql schema.sql data.sql   # data.sql debe pesar bastante más que 2 KB
unset SUPABASE_DB_URL
```

Archivos de Storage (desde la raíz del repositorio; el script baja `comprobantes` y `reembolsos`). Necesita Node 22 o más reciente: si `node --version` da `v20`, instala Node 22 antes (por ejemplo `brew install node@22`); con Node 20 el script se detiene con ese aviso y no baja nada:

```bash
cd <carpeta del repositorio>
npm install --no-save --no-audit --no-fund @supabase/supabase-js@2
read -s SUPABASE_SERVICE_ROLE_KEY   # la service role de producción; Enter
SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY="$SUPABASE_SERVICE_ROLE_KEY" \
  DESTINO=~/respaldos/0036/archivos node scripts/respaldar-comprobantes.mjs
unset SUPABASE_SERVICE_ROLE_KEY
rm -rf node_modules            # la raíz del repositorio no tiene node_modules propio: solo borra el que se acaba de instalar
git status --short             # no debe aparecer nada nuevo; si aparece package.json o package-lock.json en la raíz, bórralo
```

El script termina con `Bucket 'comprobantes': bajados N/N.` y lo mismo para `reembolsos` (antes de la 0036 dice que no existe y lo omite). Si sale con un error o con `archivos no se pudieron bajar`, vuelve a correrlo; **no sigas** con un respaldo de archivos incompleto.

Cifra todo y borra lo que quedó en claro:

```bash
cd ~/respaldos/0036
R=respaldo-0036-$(date +%F).tar.gz
tar czf "$R" roles.sql schema.sql data.sql archivos \
  && gpg --symmetric --cipher-algo AES256 "$R" \
  && [ "$(wc -c < "$R.gpg")" -gt 2048 ] \
  && rm -rf roles.sql schema.sql data.sql archivos "$R"
ls -lh "$R.gpg"                # debe existir y pesar más de 2 KB
```

El `rm` solo corre si el cifrado terminó bien y el `.gpg` pesa más de 2 KB. Si `gpg` falla o lo cancelas (la contraseña no coincide, Ctrl-C), no se borra nada: vuelve a correr el bloque. No sigas sin ver el `.gpg` en el `ls`.

**Además, las funciones que la 0036 redefine:** en el SQL Editor, abre `saskesita/supabase/snippets/respaldo_funciones_pre_0036.sql`, pégalo y córrelo. Guarda la celda completa como `respaldo_pre_0036.sql` junto al respaldo cifrado (es la reversa de `crear_pedido`, `obtener_config_publica` y de los CHECK que cambian).

**Y la configuración:** exporta a CSV `select clave, valor from public.configuracion order by clave;` (Anexo J, «Paso 0»). Es el respaldo de lo que el panel nuevo y el encendido pueden cambiar.

**No sigas sin este respaldo.**

### 0.2 Diagnóstico (solo lectura)

Corre `saskesita/supabase/snippets/0036_previo.sql` y copia el resultado a tus notas.

Esperado:
- las filas `choque_*` en `0` (si no, se corrigen a mano con la dueña **antes** de aplicar: la 0036 abortaría con la misma lista);
- `postgres_lee_storage_objects = true` y `postgres_bypassrls = true`;
- la versión de PostgreSQL ≥ 15 y las extensiones `pg_cron`, `pg_net` y `supabase_vault`.

Revisa también las lecturas previas de los Anexos B (sección «Antes», puntos 1 a 4: lo que vencería la primera corrida, `"pagos": "sin_configurar"` en `/api/health` y las preventas sin fecha) y D (preventas que esperarán el «¡Llegó!»). En el tablero de Supabase → Authentication → Providers → Email, anota si «Confirm email» está prendido (nada de la fase 3 depende de él, pero va al informe).

### 0.3 Fuera del repositorio

Sigue el Anexo F, «Paso 0.3» (`CRON_SECRET`, `SK_SECRETO_ENLACES`, Preview sin claves de producción). Además:
- el correo de contacto real, la CLABE real y el dominio verificado en Resend;
- los datos de demostración y la CLABE de la semilla no deben verse en la tienda (riesgo 15 del spec).

### 0.4 Ensayo local

Ya está hecho en el PR de la fase 3 (encendido y apagado con commit, la suite completa y la carga). La salida está en la descripción del PR. No se repite en producción.

## Paso 1 · Aplicar la 0036 (SQL Editor)

1. **En una consulta aparte**, pausa los dos procesos que tocan pedidos:

   ```sql
   select jobname, cron.alter_job(jobid, active := false)
     from cron.job where jobname in ('liberar-reservas-saskesita', 'vencer-anticipos-saskesita');
   ```

2. **Solo lectura.** Que no haya una corrida a medias:

   ```sql
   select jobid, status, start_time from cron.job_run_details
    where status in ('starting', 'running') order by start_time desc;
   ```

   Esperado: ninguna fila. Si hay, espera a que termine.
3. Aplica **entre el minuto :05 y el :55** y lejos de las 07:00, 15:00 y 16:00 UTC (los procesos de Vercel). Abre `saskesita/supabase/migrations/0036_pedido_confiable.sql` del PR, copia **todo** su contenido a una consulta nueva y pulsa **Run**. Si algo falla, la transacción entera se deshace y no queda nada a medias: anota el error, **antes de detenerte corre el bloque de reactivación del punto 5** (solo la consulta con `active := true`; sin él, las reservas vencidas no se liberan ni los anticipos vencen) y detente.
4. **Solo lectura.** La última tabla que muestra es el informe de la 0036: cópialo a tus notas. Compara el md5 de las funciones con el de la base local (lo trae la descripción del PR final de la fase 3, «md5 de la 0036»):

   ```sql
   select md5(string_agg(valor, '' order by chequeo)) from public._informe_0036(null)
    where orden > 100 and chequeo <> 'md5 _pedidos_escritura_directa()';
   ```

   Deben ser iguales. Si no, descarga el informe como CSV y compáralo con el de local, función por función, antes de seguir. Revisa sus filas 4 (descuadre de reservas), 5–6 (I1), 7 (rechazos de legado abiertos), 8 (preventas sin pieza) y 9 (contra entregas tipo #1005): cada una es una tarea para la dueña, no un error.
5. Reactiva los procesos:

   ```sql
   select jobname, cron.alter_job(jobid, active := true)
     from cron.job where jobname in ('liberar-reservas-saskesita', 'vencer-anticipos-saskesita');
   ```

   Después, invalida la etiqueta `config` de la tienda web: todavía no existe la ruta nueva, así que **guarda de nuevo la Configuración en el panel** (cualquier sección, sin cambiar nada). Haz lo mismo después de cualquier SQL que cambie `configuracion`.
6. Opcional, si usas la CLI enlazada: `supabase migration repair --status applied 0036 --linked` (y la 0034 y 0035 si estaban pendientes).

**Verificación (solo lectura):**

```sql
select public.version_esquema() as esquema,
       (select count(*) from public.dias_inhabiles where fijo) as dias_fijos,
       (select valor ->> 'activo' from public.configuracion where clave = 'pedido_confiable') as activo,
       (select count(*) from pg_policies where schemaname = 'public' and cmd = 'SELECT'
          and policyname in ('pagos_admin_all','pedido_items_admin_all','saldos_a_favor_admin_all',
                             'comprobantes_admin_all','movimientos_inventario_admin_all')) as politicas_solo_lectura,
       has_function_privilege('anon', 'public._relleno_0036(uuid[])', 'execute') as anon_relleno,
       (select count(*) from public.pedidos where estado = 'cancelado' and cancelado_origen is null) as sin_origen,
       (select string_agg(jobname || ':' || active, ', ' order by jobid) from cron.job where jobname like '%-saskesita') as jobs;
```

Esperado: `36 | 33 | false | 5 | false | 0 |` y los jobs 1 y 2 activos más `recordatorios-saskesita`, `resumen-retrasos-saskesita` y `mantenimiento-saskesita` activos. Después, las verificaciones de cada sección: Anexos B, C, D, E («Verificación») y F («Paso 1»), y las dos de abajo (§G y §H).

**§G · panel de cobro (3i).** La 0036 redefine `rechazar_revision` y `cerrar_revision_sin_aviso` (cierran por «sistema» el cargo `envio_extra` de una preventa que ya llegó). Solo lectura: debe dar `t` en los dos renglones (es la verificación del Anexo I).

```sql
select p.proname, position('cerrado_motivo = ''sistema''' in p.prosrc) > 0 as cierra_envio_extra
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('rechazar_revision', 'cerrar_revision_sin_aviso')
 order by 1;
```

**§H · aprobar un cargo `envio_extra` durante la llegada (3k).** La 0036 **no trae §H**: no hay nada más que verificar. 3k revisó el hueco que se sospechaba y no existe, porque lo cierran dos triggers de §D (`trg_pagos_envio_extra_aprobado` y `trg_pedidos_existencia_lista`); la verificación del Anexo D ya comprueba que están (deben salir las dos filas). El md5 del punto 4 cubre las funciones de esos triggers.

### Ventana: la 0036 con la tienda web vieja (hasta el Paso 4)

Explícale esto a la dueña **antes** de aplicar:
- Las transferencias nacen en «pendiente de pago»; la confirmación vieja sigue mostrando los datos bancarios.
- La subida vieja de comprobantes funciona (pasa por el trigger, con sus candados).
- «Aprobar» viejo funciona si hay comprobante. **Sin comprobante falla**: los pagos «por WhatsApp» esperan al panel nuevo.
- «Rechazar» viejo **falla** (`RECHAZO_SOLO_POR_COMPROBANTE`) en vez de cerrar el pedido.
- «Marcar preventa lista» exige el anticipo verificado y las piezas; «→ En preparación» desde preventa ya no se puede.
- Los correos viejos salen directos; los avisos nuevos nacen descartados («inactivo»).

## Paso 2 · Vault y job de avisos

Sigue el Anexo F, «Paso 2» (dos secretos de Vault con los valores que tú pegas, luego `saskesita/supabase/snippets/0036_programar_avisos.sql`). Los valores nunca entran al repositorio.

**Verificación (solo lectura):** la del Anexo F, «Paso 2» (`avisos-saskesita | */5 * * * * | … | t`).

## Paso 3 · Tipos

No hay nada que hacer en producción: `saskesita/src/types/supabase.ts` ya viene regenerado desde local en el PR.

## Paso 4 · Desplegar la tienda nueva

**Regla: si la 0036 no terminó en commit, no hay merge.**

**Ventana sin correo de confirmación: desplegar y encender el MISMO día, uno detrás del otro.** Desde el merge hasta que termina `0036_activar.sql` (Paso 5, punto 3) la tienda nueva está en línea con `pedido_confiable.activo = false`. En ese rato la clienta que compre **no recibe el correo de confirmación** con su enlace privado «Mi pedido»: la tienda nueva ya no manda correos directos y los avisos nacen descartados («inactivo») mientras la tienda esté apagada, incluidos los avisos a la tienda (`tienda_cancelacion_clienta`), que la dueña ve en el panel y no en su correo. No se pierde ningún pedido: el informe del encendido los lista y a cada clienta se le reenvía el enlace desde el panel (Paso 5, punto 5). Para que sean minutos y no horas: haz el Paso 4 en horario sin pedidos, con todo lo de la tabla de arriba a la mano, y no dejes pasar un día entre el Paso 4 y el 5.

1. Anota el id del despliegue que está en Production en Vercel (Deployments): es el destino de la reversa (Instant Rollback, Anexo I). Luego pasa el PR de `feat/fase3-pedido-confiable` a `main` de borrador a listo y haz merge.
2. Espera el despliegue y verifica (solo GET, desde tu terminal; `jq` ya viene en macOS 15 o posterior):

   ```bash
   SITIO=https://saskesitashop.com.mx
   read -s CRON_SECRET   # pega el valor y Enter
   curl -s "$SITIO/api/health" | jq '{status, esquema, activo}'
   curl -s -H "Authorization: Bearer $CRON_SECRET" "$SITIO/api/health" | jq -r .commit
   unset CRON_SECRET
   ```

   Esperado: `{"status":"ok","esquema":36,"activo":false}` y el SHA del merge. Si en unos minutos no aparece el commit nuevo, revisa el despliegue con `vercel --yes` (la trampa de los 54 días). La ventana sigue siendo compatible mientras tanto.
3. Las verificaciones de la tienda nueva: Anexo G (cabeceras, 307 de la confirmación vieja, enlace inválido), Anexo F «Paso 4» (`/api/avisos/procesar` y `/api/cron/revalidar-config`), Anexo H «después del Paso 4», Anexo I «Verificación después del despliegue» (el panel de cobro) y Anexo J «Paso 4» (la bitácora de Configuración y los Términos).

## Paso 5 · Compuerta y encendido (inmediato después del Paso 4)

**Antes:** el respaldo del Paso 0.1 es de hoy (si no, repítelo). La reversa de este paso es `saskesita/supabase/reversa/0036_desactivar.sql` (sección «Reversa»). Sin pausas desde el Paso 4 (ventana sin correo de confirmación): la dueña completa en el panel lo que falta de la tabla de arriba (Anexo J, «Paso 4.1»: proveedor, correos de la tienda, tarifas desde 4 piezas, tiempos de entrega, CLABE real, y fechas de preventa y país de origen en Productos).

1. **El mismo día, antes de encender:** la administradora publica en `/panel/legales` la versión de Términos que aprobó el abogado (con su número y fecha, sin ningún texto entre corchetes y sin el bloque [SOLO CUANDO SE ACTIVE MERCADO PAGO] mientras Mercado Pago siga apagado) y el Aviso de privacidad actualizado.
2. Las dos pruebas de correo: Anexo F, «Paso 5.1». No sigas sin las dos con `enviado_en`.
3. Abre `saskesita/supabase/snippets/0036_activar.sql`, pega todo y pulsa **Run**.
   - Si responde `ENCENDIDO_BLOQUEADO: …`, **no cambió nada**: la lista dice qué falta (datos del proveedor, el correo y el WhatsApp de Contacto iguales a los del proveedor (`contacto_proveedor`), correos de la tienda, tarifas desde 4 piezas, tiempos de entrega, CLABE real, fechas de preventa, país de origen, Términos, Aviso de privacidad (`aviso_privacidad`), días inhábiles del año siguiente (`festivos`), pruebas de correo o un job apagado). Lo que le falta al aviso (publicarlo, sin corchetes, con la fecha que citan los Términos en la cláusula 15.1 y sin la línea de copias de seguridad) sale arriba de su editor en `/panel/legales` y con `select public.pendientes_aviso_privacidad();`. Resuélvelo y vuelve a correr el archivo.
   - Si termina, la última tabla es su informe: cópialo a tus notas. El encendido también borra la clave `politica_preventa` de `textos_legales` (su texto, «los anticipos no son reembolsables en efectivo», contradice la política de reembolsos nueva) y la reversa no la devuelve: está en el CSV del Paso 0.1.
4. Invalida la etiqueta `config`:

   ```bash
   read -s CRON_SECRET
   curl -s -H "Authorization: Bearer $CRON_SECRET" https://saskesitashop.com.mx/api/cron/revalidar-config
   unset CRON_SECRET
   ```

   Esperado: `{"ok":true}`.
5. Revisa en el informe la fila 7 («pedidos abiertos con un aviso a la clienta descartado»): a cada uno, reenvíale el enlace desde el panel (Detalle del pedido → «Reenviar enlace»). La fila 6 lista todo lo que se descartó con la tienda apagada.

**Verificación (solo lectura):**

```sql
select (select valor from public.configuracion where clave = 'pedido_confiable') as pedido_confiable,
       (select valor from public.configuracion where clave = 'compensaciones_preventa') as compensaciones,
       has_function_privilege('anon', 'public.crear_pedido(jsonb)', 'execute') as anon_crea,
       has_function_privilege('anon', 'public.consumir_rate_limit(text,integer,integer)', 'execute') as anon_limite,
       has_function_privilege('authenticated', 'public.crear_pago_saldo_preventa(uuid)', 'execute') as auth_saldo,
       (select count(*) from pg_policies where policyname in
          ('comprobantes_insert_propios','comprobantes_select_propios','comprobantes_insert_propio')) as politicas_viejas;
```

Esperado: `{"activo": true, "activado_en": "<hoy>"}`, `bono_activo` y `detector_retraso_activo` en `true`, `false | false | false | 0`. En la tienda: `curl -s https://saskesitashop.com.mx/api/health | jq .activo` → `true`; las verificaciones del Anexo H «después del Paso 5» (Términos y Devoluciones con la versión publicada, sin corchetes).

## Paso 6 · Después del encendido

**Anunciar el enlace privado (solo si hay pedidos reales abiertos de antes del encendido).**

1. **Solo lectura.** Vista previa para elegir el corte y apuntar los de demostración:

   ```sql
   select pe.numero, pe.estado, pe.email, pe.creado_en
     from public.pedidos pe
    where pe.eliminado_en is null
      and pe.estado in ('pendiente_pago','por_validar','preventa_anticipo','pagado','en_preparacion','enviado','en_reparto')
    order by pe.creado_en;
   ```

2. Abre `saskesita/supabase/snippets/anunciar_enlaces.sql`, edita las dos líneas marcadas `EDITA` (el corte y los números de demostración) y córrelo. Sin corte responde `FALTA_CORTE`; con la tienda apagada, `TIENDA_APAGADA`. Repetirlo con el mismo corte no duplica correos.

**QA con un producto real, activo y barato, en horario tranquilo** (un producto oculto no sirve: `crear_pedido` rechaza lo que no está activo, y los pedidos no se borran):
1. Como invitada, compra por transferencia y acepta las casillas.
2. Abre el enlace del correo «Recibimos tu pedido»: aterriza en «Mi pedido».
3. Sube un comprobante. En el panel («Comprobantes» → «Por revisar»), recházalo con un motivo.
4. Sube otro y apruébalo.
5. Cancela el pedido desde el panel con motivo «QA» y la constancia que pide el panel; la transferencia de prueba se la devuelves tú.

## Paso 7 · Observar 48–72 h (solo lectura, dos veces al día)

1. **Invariantes:** corre `saskesita/supabase/snippets/invariantes_pedido_confiable.sql`. Debe salir **vacío**. Cada fila es un pedido (o una variante, en I4) que hay que revisar con la dueña.
2. **Avisos y procesos:** Anexo F, «Paso 7».
3. **I7 en toda la base:** la consulta 3 del Anexo E (también la incluye el snippet de invariantes).
4. **Salud:** en el panel, «Salud de procesos» y el banner de alertas, sin rojos repetidos.

**Estable** = 48–72 h con las invariantes vacías, sin incidencias repetidas y con los avisos pendientes cerca de 0. Solo entonces, el Paso 8.

## Paso 8 · Cierre 0037

**Antes:**
- **Respaldo de hoy.** Han pasado 2 o 3 días desde el Paso 0.1 y la tienda ya tiene pedidos nuevos: repite el Paso 0.1 (Opción A con la corrida de hoy, u Opción B). No sigas sin él.
- La administradora tiene 2FA y la auxiliar que revisa comprobantes, TOTP (`es_admin()` exige aal2 en cuanto hay un factor; riesgo 12 del spec).
- **Solo lectura:** el snippet de invariantes vacío (la 0037 aborta con `I1_ROTA: …` si I1 falla, sin cambiar nada).
- **Solo lectura:** ningún código usa las funciones que la 0037 revoca (lo vigila `tests/unit/rpc-revocadas.test.ts`, en verde en el PR).
- La reversa ya está en el repositorio (`saskesita/supabase/reversa/reversa-0037.sql`); el respaldo del Paso 0.1 sigue a la mano.

**Aplicar:** abre `saskesita/supabase/migrations/0037_pedido_confiable_cierre.sql`, pega todo y pulsa **Run**. Debe terminar sin filas.

**Verificación (solo lectura):**

```sql
select f, has_function_privilege('authenticated', f::regprocedure, 'execute') as autenticado
  from unnest(array['public.validar_pago(uuid,boolean)', 'public.validar_pago_saldo(uuid,boolean)',
                    'public.cancelar_pedido(uuid,text)', 'public.registrar_pago_efectivo(uuid)']) f;
select qual from pg_policies where schemaname = 'storage' and policyname = 'comprobantes_select_admin';
select prosrc like '%en_reparto>enviado%' as compatibilidad
  from pg_proc where oid = 'public._pedidos_escritura_directa()'::regprocedure;
```

Esperado: `autenticado = false` en las cuatro; la política con `es_personal('{administradora,auxiliar}'…)`; `compatibilidad = false`.

**Después:** abre la cola de «Comprobantes» con la cuenta de la dueña (con su 2FA) y abre el visor de un comprobante: debe verse. Con una cuenta de almacén, el visor debe negarse.

Opcional: `supabase migration repair --status applied 0037 --linked`.

## Reversa

**Detener solo los correos** (se puede deshacer; nada más cambia):

```sql
update public.configuracion set valor = jsonb_set(valor, '{pausado}', 'true') where clave = 'avisos';
```

**Volver a la tienda web vieja**, en este orden:
1. Si ya aplicaste la 0037: `saskesita/supabase/reversa/reversa-0037.sql` (el panel viejo usa `validar_pago`).
2. `saskesita/supabase/reversa/0036_desactivar.sql`: devuelve los permisos, recrea las tres políticas de la subida vieja y apaga la bandera, el bono y el detector. Su informe dice si la 0037 sigue aplicada (fila 5): debe decir `false`; si dice `true`, corre antes el punto 1. En seguida, mientras la tienda nueva sigue en línea, invalida la etiqueta `config` con el `curl` del Paso 5, punto 4 (si no, la tienda seguiría viéndose encendida hasta una hora).
3. `saskesita/supabase/snippets/normalizar_anticipo_monto_fijo.sql`: pasa las preventas con monto fijo a 30, 50 o 100 % (el formulario viejo no puede guardarlas y el carrito viejo mostraría 100 %). Revisa la tabla que devuelve.
4. Revierte el merge en `main` con un PR: `git revert -m 1 <sha del merge>` en una rama nueva. Si usas Instant Rollback de Vercel, después haz «Undo rollback» o `vercel promote`: en Hobby solo vuelve un paso y apaga la asignación automática de dominios.
5. Invalida la etiqueta `config` guardando la Configuración en el panel viejo.

Los enlaces `/p/…` ya enviados darán 404; se acepta.

**La base de la 0036:**
- **Nunca** restaures los cuerpos viejos de `liberar_reservas_vencidas`, `vencer_anticipos_preventa`, `validar_pago_saldo` ni `marcar_preventa_lista`: no conocen los apartados ni la regla «con comprobante no vence» y volverían a cancelar pedidos con comprobante (#1002). Se corrige hacia adelante con una 0036a.
- `crear_pedido` sí se puede restaurar sola desde `respaldo_pre_0036.sql` (es compatible con la tienda vieja).
- Para detener los procesos nuevos: Anexo F, «Si algo sale mal», y apaga los Cron Jobs del proyecto en Vercel.
- Para apagar las defensas de la 0036: el bloque «Reversa de lo de 3a» del Anexo A.
- Un cambio de Configuración que haya que deshacer: Anexo J, «Si algo sale mal (reversa)».
- Quitar funciones nuevas por sección (Anexos B, C, D, E y F) es el último recurso: solo con el respaldo del Paso 0.1, nunca sin la usuaria y nunca de una vez.

**La 0037:** `saskesita/supabase/reversa/reversa-0037.sql` (permisos, política de Storage y la rama de compatibilidad, idéntica a la de la 0036).

---

## Anexos

Copiados de los planes de cada subplan (rama `docs/plano-reorganizacion`) y de sus fragmentos, tal como se escribieron. La letra de cada anexo es la de su subplan: **Anexo G = 3g, Anexo H = 3h, Anexo I = 3i, Anexo J = 3j**. «§G» y «§H» sin la palabra «Anexo» son secciones de la propia 0036. Si un anexo y el cuerpo de arriba difieren, manda el cuerpo. En particular:
- frases como «3x no toca producción» o «lo ejecuta 3k» son del plan del subplan: el que se ejecuta es este runbook;
- las «Reversa» de los Anexos A a F son último recurso (se corrige hacia adelante con una 0036a) y no se corren sin el respaldo del Paso 0.1. **Nunca** restaures `liberar_reservas_vencidas`, `vencer_anticipos_preventa`, `validar_pago_saldo` ni `marcar_preventa_lista`, aunque el Anexo B diga «volver a ejecutar las cuatro definiciones del respaldo»: de ellas solo `crear_pedido` se restaura sola;
- el anuncio de enlaces se hace con `anunciar_enlaces.sql` (Paso 6), no con la llamada directa que muestra el Anexo C: el snippet deja fuera los pedidos de demostración.

### Anexo A · 3a, esquema, defensas y relleno (§0, §A y §R)

Nada de esto se corre ahora: 3a no toca producción. Son los pasos que 3k pega en `docs/runbooks/0036-pedido-confiable.md`.

**Antes (Paso 0, solo lectura):**
1. Respaldo de datos y archivos (spec §11, Paso 0.1).
2. En el SQL Editor de producción, `supabase/snippets/respaldo_funciones_pre_0036.sql`; guarda la celda completa como `respaldo_pre_0036.sql`, cifrado.
3. `supabase/snippets/0036_previo.sql`; copia el resultado al runbook. Las filas `choque_*` deben dar `0`; si no, se corrigen a mano con la dueña **antes** de aplicar (la guarda de 0036 abortaría con la misma lista). `postgres_lee_storage_objects` y `postgres_bypassrls` deben dar `true` (la vía vieja del trigger 1 lee `storage.objects`).

**Aplicar (Paso 1):** el archivo completo `0036_pedido_confiable.sql` (con 3b–3f ya escritas). Si algo falla, la transacción entera se deshace y no queda nada a medias.

**Verificar (solo lectura):**

```sql
select public.version_esquema()                                                        as esquema,
       (select count(*) from public.dias_inhabiles where fijo)                          as dias_fijos,
       (select valor ->> 'activo' from public.configuracion where clave = 'pedido_confiable') as activo,
       (select count(*) from pg_policies where schemaname = 'public' and cmd = 'SELECT'
          and policyname in ('pagos_admin_all','pedido_items_admin_all','saldos_a_favor_admin_all',
                             'comprobantes_admin_all','movimientos_inventario_admin_all'))  as politicas_solo_lectura,
       has_function_privilege('anon', 'public._relleno_0036(uuid[])', 'execute')       as anon_relleno,
       (select count(*) from public.pedidos where estado = 'cancelado' and cancelado_origen is null) as sin_origen;
```

Esperado: `36 | 33 | false | 5 | false | 0`. Compara además el informe del final de 0036 con el de la base local (mismos md5 por función) y revisa sus filas 4 (descuadre de reservas), 5–6 (I1), 7 (rechazos de legado abiertos), 8 (preventas sin pieza) y 9 (tipo #1005): cada una es una tarea para la dueña, no un error.

**Reversa de lo de 3a** (solo si hay que apagar las defensas; nunca se restauran los cuerpos viejos de liberar, vencer, `validar_pago_saldo` ni `marcar_preventa_lista`, spec §11):

```sql
begin;
drop trigger if exists trg_pagos_guarda on public.pagos;
drop trigger if exists trg_pagos_sincroniza_comprobantes on public.pagos;
drop trigger if exists trg_pedidos_escritura_directa on public.pedidos;
drop trigger if exists trg_inventario_reservado_directo on public.inventario;
drop trigger if exists trg_clientes_identidad on public.clientes;
drop trigger if exists trg_comprobantes_antes_insertar on public.comprobantes;
drop trigger if exists trg_comprobantes_despues_insertar on public.comprobantes;
drop trigger if exists trg_comprobantes_inmutables on public.comprobantes;
-- Las 5 políticas de solo SELECT: pega aquí SOLO la sección «-- [3] POLÍTICAS»
-- de respaldo_pre_0036.sql (cada política trae su drop + create con el texto anterior).
-- Los CHECK nuevos se quedan: aceptan todo lo que aceptaban los viejos.
commit;
```

Si el `commit` no llega (sale un error en rojo), la transacción se deshizo sola: no quedó nada a medias. Copia el error y avisa antes de reintentar.

Las tablas, columnas y datos nuevos se quedan: no estorban a la tienda web vieja. `obtener_config_publica` se restaura desde el respaldo solo si hiciera falta (es compatible). Después de cualquier cambio en `configuracion`, invalida la etiqueta `config` (spec §11, Paso 1.5).

### Anexo B · 3b, pedido y pago (§B)

3b no aplica nada en producción. La 0036 completa (con §B) se aplica en el Paso 1 del runbook de 3k. Lo que 3k debe hacer por lo de §B:

**Antes (solo SELECT, en el SQL Editor):**
0. Confirmar que existe el respaldo **con datos** del Paso 0.1 de 3k (respaldo verde de GitHub Actions o respaldo manual cifrado). Sin respaldo no se sigue.
1. Confirmar que el respaldo de `supabase/snippets/respaldo_funciones_pre_0036.sql` (3a) trae las cuatro definiciones que §B reemplaza:
   ```sql
   select p.proname, md5(p.prosrc) as md5
     from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('confirmar_pago_externo', 'crear_pedido', 'liberar_reservas_vencidas', 'puntos_segun_estado_pedido')
    order by 1;
   ```
   Guardar la salida junto al respaldo: `liberar_reservas_vencidas` debe ser la de la 0035 (contiene `'Venció el plazo de 48 h para subir el comprobante'`).
2. Ver qué podría vencer en la primera corrida del job 2 después de aplicar (sin cambiar nada). Antes de la 0036 la columna `pagos.vence_en` **no existe**: por eso se mira `creado_en`. El relleno B1 de 3a da al menos 24 h más a las transferencias y a la contra entrega abiertas, así que en las primeras 24 h solo puede vencer un pedido de **Mercado Pago** con más de 24 h:
   ```sql
   select p.numero, p.metodo_pago, p.estado, p.creado_en
     from public.pedidos p
    where p.estado in ('pendiente_pago', 'por_validar')
      and p.metodo_pago = 'mercadopago'
      and p.creado_en < now() - interval '24 hours'
      and not exists (select 1 from public.pagos pg where pg.pedido_id = p.id and pg.estado = 'aprobado')
    order by p.creado_en;
   ```
   Esperado: **0 filas** (Mercado Pago no está activo en producción). Si sale alguna, **detente y avísale al usuario** antes de aplicar: no la arregles tú.
3. Abrir `https://saskesitashop.com.mx/api/health` y confirmar `"pagos": "sin_configurar"`. Si dijera `ok`, el checkout viejo ofrecería Mercado Pago y, con la 0036, la compra respondería `METODO_NO_DISPONIBLE`: **detente y avísale al usuario**.
4. Listar las preventas activas sin fecha estimada: desde la 0036 ya no se venden (`PREVENTA_SIN_FECHA`).
   ```sql
   select nombre from public.productos
    where es_preventa and estado = 'activo' and fecha_estimada_llegada is null
    order by nombre;
   ```
   Esperado: **0 filas**. Si sale alguna, la dueña le pone fecha desde el panel actual (editor de productos) antes de aplicar, o el usuario decide aceptar que no se venda unas horas.

**Después (solo SELECT):**
```sql
select f, has_function_privilege('anon', to_regprocedure(f), 'execute') as anon,
          has_function_privilege('authenticated', to_regprocedure(f), 'execute') as auth
  from unnest(array[
    'public.aprobar_revision(uuid,uuid[],numeric,text,text,date)',
    'public.rechazar_revision(uuid,uuid[],text,text,numeric)',
    'public.cerrar_revision_sin_aviso(uuid,text,text)',
    'public.adjuntar_comprobante_panel(uuid,text,text,text,date)',
    'public.extender_plazo_pago(uuid,integer,text)',
    'public.extender_plazos_masivo(integer,text)',
    'public.registrar_pago_contra_entrega(uuid)',
    'public.entregar_contra_entrega(uuid)',
    'public.cancelar_pedido_panel(uuid,text,text,jsonb)',
    'public.liberar_reservas_vencidas()',
    'public._caida_total(uuid,text,text)',
    'public._revertir_pena_preventa(uuid,date)',
    'public.confirmar_pago_externo(text,text)',
    'public.reembolso_por(public.pedidos)']) f;
-- Esperado: anon = false en todas; auth = true en las 9 de panel y en reembolso_por,
-- y false en liberar_reservas_vencidas, _caida_total, _revertir_pena_preventa y confirmar_pago_externo.
select count(*) from public.procesos_incidencias where proceso = 'liberar_reservas_vencidas';
-- Esperado: 0 después de la primera corrida del job 2.
```
Si cualquier resultado no coincide con lo esperado, **no improvises**: copia la salida, detente y avísale al usuario; la reversa la decide 3k.

**Reversa (solo si 3k decide revertir la 0036 completa, con su runbook §11):** volver a ejecutar las cuatro definiciones del respaldo (con `confirmar_pago_externo`, D11) y borrar lo nuevo de §B:
```sql
drop view if exists public.v_pagos_tardios, public.v_revisiones_por_revisar,
                    public.v_rondas_abiertas, public.v_pagos_esperando;
drop function if exists public.aprobar_revision(uuid, uuid[], numeric, text, text, date),
  public.rechazar_revision(uuid, uuid[], text, text, numeric),
  public.cerrar_revision_sin_aviso(uuid, text, text),
  public.adjuntar_comprobante_panel(uuid, text, text, text, date),
  public._revertir_pena_preventa(uuid, date),
  public.extender_plazo_pago(uuid, int, text),
  public.extender_plazos_masivo(int, text),
  public.registrar_pago_contra_entrega(uuid),
  public.entregar_contra_entrega(uuid),
  public.cancelar_pedido_panel(uuid, text, text, jsonb),
  public._caida_total(uuid, text, text),
  public.reembolso_por(public.pedidos);
```
La reversa la escribe y la prueba 3k en local antes de producción. Nunca se ejecuta sin el respaldo del Paso 0.1.

---

### Anexo C · 3c, enlace privado, códigos y subida (§C)

Este subplan **no toca producción**. La 0036 completa (con §C) se aplica en 3k, Paso 1 del runbook `docs/runbooks/0036-pedido-confiable.md`, con respaldo antes y reversa. Para ese runbook, 3c aporta:

**Verificación (solo SELECT), después de aplicar la 0036:**

```sql
select count(*) = 14 as servidor_3c,
       bool_and(not has_function_privilege('anon', p.oid, 'execute')
            and not has_function_privilege('authenticated', p.oid, 'execute')
            and has_function_privilege('service_role', p.oid, 'execute')) as permisos_ok
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('abrir_acceso','registrar_acceso_aviso','revocar_acceso','rotar_accesos',
                     'reenviar_enlace_vencido','solicitar_codigo','marcar_envio_codigo','canjear_codigo',
                     'mi_pedido','contexto_subida','autorizar_subida_comprobante','registrar_comprobante',
                     'subidas_huerfanas','anunciar_enlaces_pedidos_abiertos');
```

Esperado: `true | true`.

**Anuncio de enlaces (Paso 6 del runbook, después del encendido):** `select public.anunciar_enlaces_pedidos_abiertos('<corte>');` solo funciona con `pedido_confiable.activo = true`. Si responde `PEDIDO_CONFIABLE_INACTIVO`, no se encendió: no hay nada que deshacer, primero se corre `0036_activar.sql`. Repetirlo con el mismo corte devuelve 0 y no manda correos dobles.

**Reversa de §C** (último recurso, en los anexos del runbook de 3k, sin probar: spec §11 corrige hacia adelante con una 0036a; las funciones son nuevas y no hay datos que restaurar):

```sql
drop function if exists public.abrir_acceso(text), public.registrar_acceso_aviso(bigint, bytea),
  public.revocar_acceso(text), public.rotar_accesos(text, text, uuid), public.reenviar_enlace_vencido(text),
  public.solicitar_codigo(text, text), public.marcar_envio_codigo(uuid, boolean), public.canjear_codigo(text, text),
  public.mi_pedido(text, text, uuid), public.contexto_subida(text, text, uuid),
  public.autorizar_subida_comprobante(text, text, uuid, text, int, text, uuid),
  public.registrar_comprobante(text, text, uuid, text, text, text, uuid),
  public.subidas_huerfanas(int, int), public.anunciar_enlaces_pedidos_abiertos(timestamptz),
  public.reenviar_enlace_pedido(uuid, boolean), public.corregir_correo_pedido(uuid, text, text),
  public._mi_pedido_mixto(uuid), public._mi_pedido_compensaciones(uuid, boolean), public._mi_pedido_cancelacion(uuid),
  public._pago_vigente(uuid), public._pago_subible(uuid), public._comprobante_propio(uuid, uuid, boolean, uuid),
  public._emitir_codigo(uuid, text, bytea), public._consumir_codigo(uuid, text, text, bytea),
  public._pedido_por_numero(text), public._enmascarar_correo(text), public._aviso_seguridad(uuid, text, jsonb);
```

(Los stubs `_mi_pedido_*` se borran solo si también se revierten 3d y 3e, que los redefinen.)

---

### Anexo D · 3d, preventas (§D)

3d no toca producción. Cuando 3k aplique la 0036 completa (runbook `docs/runbooks/0036-pedido-confiable.md`, Pasos 0–1), estas son las lecturas y la reversa de lo que agrega §D. Todo lo de esta sección es **solo SELECT**, salvo la reversa, que solo se corre si 3k decide revertir.

**Antes (Paso 0.1):** `supabase/snippets/respaldo_funciones_pre_0036.sql` (3a) ya respalda `vencer_anticipos_preventa`, `marcar_preventa_lista`, `validar_pago_saldo` y `crear_pago_saldo_preventa`. No restaures las tres primeras en una reversa (spec §11): volverían a meter los defectos de 0034; se corrige hacia adelante.

**Lecturas previas útiles para la dueña (Paso 0.2):**

```sql
-- Preventas que la expand dejará esperando el aviso «¡Llegó!» (plazo sin arrancar).
select p.numero, p.preventa_lista_en, g.vence_en
  from public.pedidos p
  join public.pagos g on g.pedido_id = p.id and g.concepto = 'saldo' and g.estado = 'pendiente'
 where p.estado = 'preventa_anticipo'
 order by p.preventa_lista_en nulls last;

-- Renglones de preventa con la fecha prometida a más de 90 días (candidatos del detector al encender).
select p.numero, i.producto_nombre, i.llegada_prometida
  from public.pedido_items i join public.pedidos p on p.id = i.pedido_id
 where p.estado = 'preventa_anticipo' and i.es_preventa and i.llegada_prometida + 90 < current_date;
```

**Verificación (Paso 1, después de aplicar):**

```sql
select count(*) = 23 as funciones_3d
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.prosecdef
   and p.proname in ('_aprobar_saldo_preventa','validar_pago_saldo','crear_pago_saldo_preventa',
                     '_soltar_apartados','_ofertas_retraso_sin_efecto','_cerrar_envio_extra','_paso_lista',
                     '_registrar_llegada','registrar_llegada','marcar_preventa_lista','iniciar_plazo_liquidacion',
                     '_pena_preventa','_vencer_preventa','vencer_anticipos_preventa','_revertir_pena_preventa',
                     '_cancelar_renglones_preventa','cancelar_preventa_renglones','detectar_preventas_retrasadas',
                     'confirmar_ofertas_retraso','descartar_oferta_retraso','_crear_cargo_envio_extra',
                     'pedir_envio_existencia','enviar_existencia_mixto');
select has_function_privilege('anon', 'public.registrar_llegada(uuid, uuid[])', 'execute') as anon_llegada,
       has_function_privilege('authenticated', 'public.pedir_envio_existencia(text, text, uuid)', 'execute') as auth_servidor,
       has_function_privilege('authenticated', 'public._vencer_preventa(uuid, uuid)', 'execute') as auth_interna;
select tgname from pg_trigger
 where tgname in ('trg_pagos_envio_extra_aprobado', 'trg_pedidos_existencia_lista') order by 1;
```

Expected: `true`; `false | false | false`; dos filas. (Las otras funciones de §D, `enviar_lo_de_existencia`, `_envio_extra_aprobado`, `_pedidos_existencia_lista` y `_mi_pedido_mixto`, se revisan con el md5 del informe genérico de §R. El índice `uq_pagos_envio_extra_pendiente` es de 3a.)

Después de la siguiente corrida del jobid 1 (`vencer-anticipos-saskesita`, 03:00 en Acapulco):

```sql
select status, return_message, start_time from cron.job_run_details
 where jobid = (select jobid from cron.job where jobname = 'vencer-anticipos-saskesita')
 order by start_time desc limit 3;
select proceso, error, creado_en from public.procesos_incidencias
 where proceso in ('vencer_anticipos_preventa', 'detectar_preventas_retrasadas')
 order by creado_en desc limit 20;
```

Expected: `succeeded`; incidencias vacías o solo `AVISO_NO_ENTREGADO:…` (alertas de correo, no errores). Si aparece otro error, no se corrige a mano en producción: se copia el texto y se avisa al usuario.

**Reversa de §D** (solo si 3k decide revertir y **después** del respaldo del Paso 0.1). Las funciones de §D **no se borran**: `vencer_anticipos_preventa` (jobid 1, cada noche), `marcar_preventa_lista` y `validar_pago_saldo` se corrigen hacia adelante (spec §11) y llaman a `_vencer_preventa`, `_registrar_llegada`, `_aprobar_saldo_preventa` y compañía; borrarlas haría fallar el cron y el panel viejo. La reversa solo apaga lo que la tienda web vieja no conoce: los dos triggers nuevos y las RPC nuevas.

```sql
begin;
drop trigger if exists trg_pagos_envio_extra_aprobado on public.pagos;
drop trigger if exists trg_pedidos_existencia_lista on public.pedidos;
revoke execute on function public.registrar_llegada(uuid, uuid[]), public.iniciar_plazo_liquidacion(uuid),
  public.cancelar_preventa_renglones(uuid, uuid[], text, text), public.confirmar_ofertas_retraso(uuid[]),
  public.descartar_oferta_retraso(uuid, text, text), public.enviar_existencia_mixto(uuid, text, timestamptz, text),
  public.enviar_lo_de_existencia(uuid, public.paqueteria, text)
  from authenticated;
revoke execute on function public.pedir_envio_existencia(text, text, uuid) from service_role;
commit;
```

Verificación de la reversa (solo SELECT): `select count(*) from pg_trigger where tgname in ('trg_pagos_envio_extra_aprobado', 'trg_pedidos_existencia_lista');` → `0`. Para deshacerla basta volver a correr la 0036 completa (es re-ejecutable). Antes de revocar `registrar_llegada` y compañía, la tienda web nueva (3g–3j) debe estar revertida, porque las llama; y la reversa de 3e va antes, porque 3e reutiliza `_cancelar_renglones_preventa`. `_revertir_pena_preventa` y `_mi_pedido_mixto` vuelven a sus stubs solo si 3k revierte §B y §C.

---

### Anexo E · 3e, compensaciones y «Cancelar mi compra» (§E)

§E no se aplica sola: va dentro de la 0036 completa (Paso 1), después del respaldo del Paso 0.1. Nada de aquí escribe en producción salvo la reversa, que solo se corre si la 0036 se revierte.

#### Anexo E · Verificación (solo SELECT), después de aplicar la 0036

```sql
-- 1. Las 32 funciones de §E existen con sus permisos.
select count(*) filter (where p.proname in (
         'solicitar_codigo_cancelacion','cancelar_por_clienta','solicitar_devolucion','confirmar_recibido',
         'solicitar_codigo_confirmacion','elegir_compensacion','reclamar_credito_pendiente')
         and not has_function_privilege('anon', p.oid, 'execute')
         and not has_function_privilege('authenticated', p.oid, 'execute')
         and has_function_privilege('service_role', p.oid, 'execute')) = 7 as servidor_ok,
       count(*) filter (where p.proname in (
         'registrar_eleccion_compensacion','marcar_compensacion_transferida','reabrir_compensacion',
         'cancelar_compensacion','registrar_bonificacion','registrar_compensacion_manual',
         'cancelar_por_clienta_panel','registrar_devolucion_panel','marcar_devolucion_enviada',
         'marcar_devolucion_recibida','rechazar_devolucion')
         and not has_function_privilege('anon', p.oid, 'execute')
         and has_function_privilege('authenticated', p.oid, 'execute')) = 11 as panel_ok,
       count(*) filter (where p.proname in (
         '_bloquear_pedido','_opciones_devolucion','_devolver_hasta','_emitir_codigo_pedido',
         '_canjear_codigo_pedido','_cancelar_pedido_interno','_cancelacion_ya_hecha','_cancelacion_clienta',
         '_cancelacion_clienta_parcial','_contexto_eleccion','_credito_de',
         '_validar_eleccion','_eleccion_ya_hecha','_aplicar_eleccion')
         and not has_function_privilege('anon', p.oid, 'execute')
         and not has_function_privilege('authenticated', p.oid, 'execute')
         and not has_function_privilege('service_role', p.oid, 'execute')) = 14 as internas_ok
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace;

-- 2. El trigger de 3a que fija entregado_en (la ventana de L1 depende de él) existe.
select count(*) = 1 as trigger_ok
  from pg_trigger where tgname = 'trg_pedidos_origen_cancelacion' and not tgisinternal;

-- 3. I7 en toda la base (debe salir vacío; repetir en el Paso 7 «Observar 48–72 h»).
select p.numero, b.*
  from public.pedidos p
  cross join lateral public._bolsa(p.id) b
 where b.bp < 0 or b.bs < 0
    or (select coalesce(sum(c.monto_transferir - c.monto_bonificacion), 0)
          from public.compensaciones c where c.pedido_id = p.id and c.estado = 'transferido')
     > (select coalesce(sum(c.monto_de_pago), 0)
          from public.compensaciones c
         where c.pedido_id = p.id and c.estado not in ('cancelada', 'sin_efecto', 'propuesta'));
```

Esperado: `true | true | true`, `true` y **ninguna fila** en la 3.

#### Anexo E · Reversa de §E

Último recurso, solo si se revierte la 0036 completa (va en los anexos del runbook de 3k, sin
probar allí; spec §11: lo normal es corregir hacia adelante con una 0036a). Las funciones son nuevas; los datos que dejaron (`compensaciones`, `devoluciones`,
`codigos_acceso`, `avisos`) viven en tablas de 3a. Los dos `_mi_pedido_*` vuelven a los stubs de 3c
(no se borran: `mi_pedido` los llama).

```sql
begin;
set local lock_timeout = '5s';
drop function if exists
  public.solicitar_codigo_cancelacion(text, text, uuid),
  public.cancelar_por_clienta(text, text, uuid, text, uuid[]),
  public.cancelar_por_clienta_panel(uuid, text, timestamptz, boolean, text, uuid[]),
  public.solicitar_devolucion(text, text, uuid, text, uuid[]),
  public.confirmar_recibido(text, text, uuid),
  public.registrar_devolucion_panel(uuid, text, text, timestamptz, uuid[], text),
  public.marcar_devolucion_enviada(uuid, text, timestamptz),
  public.marcar_devolucion_recibida(uuid, text, text),
  public.rechazar_devolucion(uuid, text, text),
  public.solicitar_codigo_confirmacion(text, text, uuid, uuid, text, text),
  public.elegir_compensacion(text, text, uuid, uuid, text, text, text, text, text),
  public.reclamar_credito_pendiente(uuid, uuid, text),
  public.registrar_eleccion_compensacion(uuid, text, text, text, text, boolean, text),
  public.marcar_compensacion_transferida(uuid, text, text, text, timestamptz, text, text),
  public.reabrir_compensacion(uuid, text),
  public.cancelar_compensacion(uuid, text),
  public.registrar_bonificacion(uuid, numeric, text),
  public.registrar_compensacion_manual(uuid, text, numeric, text[], text, timestamptz, uuid),
  public._cancelacion_clienta(uuid, timestamptz, uuid[], jsonb),
  public._cancelacion_clienta_parcial(uuid, uuid[]),
  public._cancelacion_ya_hecha(uuid, uuid[]),
  public._cancelar_pedido_interno(uuid, text, text),
  public._aplicar_eleccion(uuid, text, text, text, text, text, timestamptz),
  public._eleccion_ya_hecha(uuid, text, text),
  public._validar_eleccion(uuid, text, text),
  public._credito_de(uuid),
  public._contexto_eleccion(uuid, text, text),
  public._canjear_codigo_pedido(uuid, text, text, bytea),
  public._emitir_codigo_pedido(uuid, text, bytea),
  public._devolver_hasta(timestamptz),
  public._opciones_devolucion(uuid),
  public._bloquear_pedido(uuid);

create or replace function public._mi_pedido_compensaciones(p_pedido_id uuid, p_por_sesion boolean)
returns jsonb language sql stable security definer set search_path = '' as $$ select '[]'::jsonb; $$;
revoke all on function public._mi_pedido_compensaciones(uuid, boolean) from public, anon, authenticated, service_role;

create or replace function public._mi_pedido_cancelacion(p_pedido_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select '{"puede_cancelar": false, "solo_preventa": false, "cancelar_hasta": null, "devolucion": null}'::jsonb;
$$;
revoke all on function public._mi_pedido_cancelacion(uuid) from public, anon, authenticated, service_role;
commit;
```

Verificación de la reversa (solo SELECT):
`select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('cancelar_por_clienta','elegir_compensacion','_bloquear_pedido');` → `0`.

### Anexo F · 3f, avisos, Vault, job de avisos y pruebas de correo (§F)

Cada bloque dice en qué paso va. Todo lo marcado «solo lectura» es un SELECT; lo demás lo ejecuta la usuaria en el SQL Editor de producción, nunca un agente.

Con `pedido_confiable.activo = false`, todo lo de 3f queda instalado pero **no manda nada**: los avisos nacen descartados («inactivo»), salvo el de prueba.

**Respaldo:** los únicos pasos de este anexo que escriben en producción son el «Paso 2» de este anexo (dos secretos de Vault y un job) y, si hace falta, «Si algo sale mal». No empieces ese paso sin el respaldo verde del Paso 0.1 del cuerpo del runbook. Cada escritura tiene su reversa en «Si algo sale mal».

#### Anexo F · Paso 0.3 · Antes (fuera del repo)

1. En Vercel → Project → Settings → Environment Variables (**Production**):
   - `CRON_SECRET`: si no existe, créalo (`openssl rand -base64 32`). Guarda el valor en tu gestor de contraseñas: lo vas a pegar en Vault en el Paso 2.
   - `SK_SECRETO_ENLACES`: créalo con `openssl rand -base64 32`. **No** lo compartas ni lo pegues en ningún chat.
   - `LIMPIEZA_HUERFANOS`: **no la crees todavía** (la limpieza queda apagada hasta que el respaldo del bucket corra con datos).
2. Revisa que **Preview** no tenga `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY` ni `SK_SECRETO_ENLACES` de producción.

**Solo lectura** (SQL Editor):

```sql
select extname, extversion from pg_extension
 where extname in ('pg_cron', 'pg_net', 'supabase_vault') order by extname;
select count(*) as secretos_ya_creados from vault.decrypted_secrets
 where name in ('saskesita_cron_secret', 'saskesita_url_avisos');
select jobid, jobname, schedule, active from cron.job order by jobid;
```

Esperado: tres extensiones; `secretos_ya_creados = 0`; solo `1 | vencer-anticipos-saskesita` y `2 | liberar-reservas-saskesita`. Si ya existe algún job `*-saskesita` distinto, **detente** y avisa.

#### Anexo F · Paso 1 · Después de aplicar la 0036 (solo lectura)

**a) Funciones y permisos de 3f**

```sql
select f,
       has_function_privilege('anon', f::regprocedure, 'execute')          as anon,
       has_function_privilege('authenticated', f::regprocedure, 'execute') as autenticado,
       has_function_privilege('service_role', f::regprocedure, 'execute')  as servidor
  from unnest(array[
    'public.tomar_avisos(integer,uuid)', 'public.marcar_aviso(bigint,text,text)',
    'public.programar_recordatorios()',
    'public.salud_procesos()', 'public.alertas_panel()',
    'public.enviar_aviso_prueba(boolean)', 'public.marcar_aviso_rebotado(bigint,text)',
    'public.resumen_diario_tienda()', 'public.mantenimiento_diario()', 'public.disparar_avisos()',
    'public._aviso_por_cambio()', 'public._premisa_aviso(public.avisos)', 'public._render_aviso(public.avisos)',
    'public._regla_no_liquidada_efectiva(uuid)', 'public._cuota_subidas()'
  ]) f;
```

Esperado: `anon = false` en las 15. `autenticado = true` **solo** en `salud_procesos`, `alertas_panel`, `enviar_aviso_prueba` y `marcar_aviso_rebotado`. `servidor = true` **solo** en esas cuatro (privilegio por defecto de Supabase; revisan el rol adentro) y en `tomar_avisos`, `marcar_aviso` y `programar_recordatorios` (su `grant`); `servidor = false` en las otras ocho (las internas y de cron). Si algo no coincide, **detente** y avisa: no lo corrijas a mano.

**b) Trigger y jobs**

```sql
select tgname, tgenabled from pg_trigger
 where tgrelid = 'public.pedidos'::regclass and tgname = 'trg_pedidos_avisos';
select jobid, jobname, schedule, active from cron.job where jobname like '%-saskesita' order by jobid;
```

Esperado: `trg_pedidos_avisos | O`. Los jobid 1 y 2 sin cambios, más `recordatorios-saskesita` (`15 * * * *`), `resumen-retrasos-saskesita` (`0 14 * * *`) y `mantenimiento-saskesita` (`30 10 * * *`), los tres `active = true`. **Todavía no** existe `avisos-saskesita`.

**c) La bandeja descarta mientras la tienda está apagada** (después de que alguien cambie el estado de un pedido o de la primera corrida de `recordatorios-saskesita`):

```sql
select tipo, count(*) from public.avisos
 where descartado_en is not null and ultimo_error = 'inactivo'
 group by tipo order by tipo;
select count(*) as pendientes from public.avisos where enviado_en is null and descartado_en is null;
```

Esperado: solo filas «inactivo»; `pendientes = 0`.

#### Anexo F · Paso 2 · Vault y job de avisos

1. En una consulta nueva, pega **tu** valor de `CRON_SECRET` (el mismo de Vercel) y ejecuta:

   ```sql
   select vault.create_secret('<mismo valor que CRON_SECRET>', 'saskesita_cron_secret');
   select vault.create_secret('https://saskesitashop.com.mx/api/avisos/procesar', 'saskesita_url_avisos');
   ```

   Después borra la consulta del editor (el valor no debe quedar guardado como «snippet»).
2. Abre `saskesita/supabase/snippets/0036_programar_avisos.sql` del PR, pega todo su contenido en una consulta nueva y pulsa **Run**. Si responde `FALTAN_SECRETOS_VAULT`, repite el punto 1.

**Verificar (solo lectura):**

```sql
select jobid, jobname, schedule, command, active from cron.job where jobname = 'avisos-saskesita';
select count(*) from vault.decrypted_secrets where name in ('saskesita_cron_secret', 'saskesita_url_avisos');
```

Esperado: una fila `avisos-saskesita | */5 * * * * | select public.disparar_avisos(); | t`; el conteo da `2`.

Diez minutos después:

```sql
select status, return_message, start_time from cron.job_run_details
 where jobid = (select jobid from cron.job where jobname = 'avisos-saskesita')
 order by start_time desc limit 3;
select proceso, error, creado_en from public.procesos_incidencias
 where proceso = 'disparar_avisos' order by creado_en desc limit 5;
```

Esperado: `succeeded`; ninguna incidencia `FALTAN_SECRETOS_VAULT` posterior al punto 2. Mientras no haya avisos pendientes, el job no llama a la tienda web (no aparece nada nuevo en `avisos_disparos`): eso es correcto antes del despliegue.

**Si rotas `CRON_SECRET`** (en Vercel), actualiza Vault con el mismo valor y repite la prueba del Paso 5.1:

```sql
select vault.update_secret((select id from vault.secrets where name = 'saskesita_cron_secret'), '<nuevo valor>');
```

#### Anexo F · Paso 4 · Después del despliegue (solo lectura, desde tu terminal)

```bash
read -s CRON_SECRET   # pega el valor y Enter; no queda en el historial
curl -s -o /dev/null -w '%{http_code}\n' https://saskesitashop.com.mx/api/avisos/procesar
curl -s -H "Authorization: Bearer $CRON_SECRET" https://saskesitashop.com.mx/api/avisos/procesar
curl -s -H "Authorization: Bearer $CRON_SECRET" https://saskesitashop.com.mx/api/cron/revalidar-config
unset CRON_SECRET
```

Esperado: `401`; `{"ok":true,"enviados":0,"fallidos":0}`; `{"ok":true}`. Un `503` significa que falta `CRON_SECRET` en Vercel (Production).

`/api/cron/revalidar-config` es la forma de «invalidar la etiqueta `config`» que piden el Paso 1 (punto 5) y el Paso 5 (punto 4) del cuerpo del runbook. Antes del despliegue esa ruta no existe: en el Paso 1 se invalida guardando de nuevo la Configuración en el panel.

#### Anexo F · Paso 5.1 · Prueba de correo (compuerta del encendido)

1. En el panel → Configuración, pulsa «Enviar prueba» (inmediata) y luego «Enviar prueba programada». Llegan a los correos de `avisos.correos_tienda`.
2. **Solo lectura**, hasta 10 minutos después:

   ```sql
   select id, datos->>'programado' as programado, creado_en, enviado_en, intentos, ultimo_error, descartado_en
     from public.avisos where tipo = 'prueba' order by id desc limit 2;
   select d.request_id, d.creado_en, r.status_code, r.timed_out, r.error_msg
     from public.avisos_disparos d
     left join net._http_response r on r.id = d.request_id
    order by d.creado_en desc limit 3;
   ```

   Esperado: las dos filas con `enviado_en` no nulo, a ≤ 10 minutos de `creado_en`, y `descartado_en` nulo; el disparo más reciente posterior a la prueba programada con `status_code = 200` y `timed_out = false`. Si `status_code = 401`, el secreto de Vault no coincide con `CRON_SECRET`; si es `503`, falta en Vercel; si `enviado_en` sigue nulo con `ultimo_error` de Resend, revisa el dominio verificado.
3. **No** sigas al `0036_activar.sql` sin las dos pruebas enviadas.

#### Anexo F · Paso 7 · Observar (solo lectura)

```sql
select tipo, count(*) filter (where enviado_en is not null) as enviados,
       count(*) filter (where descartado_en is not null and ultimo_error <> 'inactivo') as descartados,
       count(*) filter (where enviado_en is null and descartado_en is null) as pendientes
  from public.avisos where creado_en > now() - interval '24 hours'
 group by tipo order by tipo;
select ultimo_error, count(*) from public.avisos
 where descartado_en > now() - interval '24 hours' and ultimo_error <> 'inactivo'
 group by ultimo_error order by 2 desc;
select proceso, error, count(*) from public.procesos_incidencias
 where creado_en > now() - interval '24 hours' group by proceso, error;
```

Esperado: `pendientes` cerca de 0; descartes solo por `caducado`, `premisa` o `agrupado:…`; ninguna incidencia repetida. El panel muestra lo mismo en «Salud de procesos» y en el banner de alertas.

#### Anexo F · Si algo sale mal

**Detener los correos sin tocar nada más** (se puede deshacer):

```sql
update public.configuracion set valor = jsonb_set(valor, '{pausado}', 'true') where clave = 'avisos';
```

Con la pausa, nadie toma avisos y la caducidad sigue corriendo. Para reanudar, el mismo `update` con `'false'`.

**Detener los procesos nuevos de la 0036** (sin tocar los jobid 1 y 2; no da error si el job de avisos todavía no existe):

```sql
select cron.unschedule(jobname) from cron.job where jobname = 'avisos-saskesita';
select cron.alter_job(jobid, active := false) from cron.job
 where jobname in ('recordatorios-saskesita', 'resumen-retrasos-saskesita', 'mantenimiento-saskesita');
```

Para reactivarlos:

```sql
select cron.alter_job(jobid, active := true) from cron.job
 where jobname in ('recordatorios-saskesita', 'resumen-retrasos-saskesita', 'mantenimiento-saskesita');
```

y vuelve a correr el snippet del Paso 2 (crea otra vez `avisos-saskesita`).

**Quitar 3f por completo** es solo un último recurso de los anexos del runbook de 3k (spec §11: se corrige hacia adelante con una 0036a). Las funciones de 3f son nuevas y no hay cuerpos viejos que restaurar:

```sql
select cron.unschedule(jobname) from cron.job
 where jobname in ('avisos-saskesita', 'recordatorios-saskesita', 'resumen-retrasos-saskesita', 'mantenimiento-saskesita');
drop trigger if exists trg_pedidos_avisos on public.pedidos;
drop function if exists
  public.tomar_avisos(int, uuid), public.marcar_aviso(bigint, text, text),
  public.programar_recordatorios(), public.resumen_diario_tienda(), public.mantenimiento_diario(),
  public.disparar_avisos(), public.salud_procesos(), public.alertas_panel(),
  public.enviar_aviso_prueba(boolean), public.marcar_aviso_rebotado(bigint, text),
  public._aviso_por_cambio(), public._premisa_aviso(public.avisos), public._render_aviso(public.avisos),
  public._regla_no_liquidada_efectiva(uuid), public._cuota_subidas();
```

Los secretos de Vault se pueden dejar: sin el job no se usan.

### Anexo G · 3g, «Mi pedido» y seguridad de la tienda web

Este subplan **no toca producción** ni tiene SQL. Llega a producción con el merge de `feat/fase3-pedido-confiable` a main (3k, runbook `docs/runbooks/0036-pedido-confiable.md`, Paso 4), **después** de aplicar la 0036 (Paso 1). Para ese runbook, 3g aporta:

**Antes (respaldo y variables):**
- El respaldo de la BD y del bucket `comprobantes` del Paso 0.1 cubre esto: 3g no escribe datos propios, solo llama las RPC de 3c–3e.
- En Vercel (Production) deben existir `SUPABASE_SERVICE_ROLE_KEY` (ya está) y `CRON_SECRET` (Paso 0.3). Sin `SUPABASE_SERVICE_ROLE_KEY`, «Mi pedido» responde «No pudimos abrir este pedido» y los límites por IP bloquean (fallan cerrados): es lo esperado, no un error que se arregle quitando el límite.

**Verificación después del despliegue (solo lecturas, desde la terminal de tu computadora; no hace falta instalar nada más que `curl`, que ya viene en macOS):**

```bash
SITIO=https://saskesitashop.com.mx
curl -s "$SITIO/api/health"; echo
curl -sI "$SITIO/pedido/recuperar" | grep -i -E '^(cache-control|referrer-policy|x-robots-tag):'
curl -sI "$SITIO/confirmacion/SK-00001?status=approved" | grep -i -E '^(HTTP/|location:)'
curl -sI "$SITIO/p/no-es-un-token" | grep -i -E '^(HTTP/|location:)'
```

Esperado:
- la primera línea es un JSON con `"status":"ok"`, `"esquema":36` y `"activo":false` antes del encendido (Paso 5), y `"activo":true` después. **No** trae `commit` (solo sale con la clave del cron; el runbook de 3k lo comprueba desde Vercel, sin escribir la clave en la terminal);
- `cache-control` **contiene** `no-store` (Vercel puede agregar `no-cache` o `must-revalidate`), `referrer-policy: no-referrer` y `x-robots-tag: noindex`;
- `HTTP/2 307` con `location: /pedido/SK-00001?status=approved`;
- `HTTP/2 303` con `location: https://saskesitashop.com.mx/pedido/recuperar?motivo=vencido`.

Nada de esto cambia pedidos ni pagos. La última línea suma una visita al contador de intentos de tu IP (`rate_limits`), igual que cualquier visita a un enlace; se borra sola al minuto. Si algo no sale como se espera, **no** sigas al Paso 5: avisa y usa la reversa.

**Reversa:** revertir el merge en main (Paso 4 del runbook de 3k). El 307 es temporal a propósito: al revertir, `/confirmacion/<numero>` vuelve a ser la página vieja y la tienda vieja sigue funcionando con la 0036 aplicada (ventana de compatibilidad, spec §11). Las cookies `sk_token` que queden en los navegadores no hacen nada en la tienda vieja.

---

### Anexo H · 3h, checkout legal y Mercado Pago (incluye su encendido aparte)

3h **no** cambia la BD de producción ni tiene SQL propio. Su código llega a producción con el PR final de la fase 3 (3k, Paso 4) y su copia legal se enciende con `0036_activar.sql` (Paso 5).

**Antes (lo hace 3k):** respaldo de §11 Paso 0 y 0036 aplicada y confirmada; `/api/health` con `esquema: 36` antes del merge. Sin eso, `crearPedidoAction` responde «La tienda está en mantenimiento» (compuerta de la Tarea 6), que es el comportamiento buscado.

**Verificación después del Paso 4 (solo SELECT, SQL Editor de producción):**

```sql
-- Los pedidos nuevos ya nacen con el enlace privado y con la tarifa por piezas.
select p.numero, p.estado, p.envio_costo, p.version_terminos, p.acepto_terminos_en,
       (select count(*) from public.pedido_accesos a where a.pedido_id = p.id) as accesos,
       (select sum(i.cantidad) from public.pedido_items i where i.pedido_id = p.id) as piezas
  from public.pedidos p
 order by p.creado_en desc
 limit 5;
```

Expected: `accesos ≥ 1` en los pedidos creados después del despliegue; con la tienda apagada, `version_terminos` y `acepto_terminos_en` pueden ser null.

**Verificación después del Paso 5 (encendido):** un pedido de QA (Paso 6) debe tener `acepto_terminos_en` y `version_terminos` no nulos; en la tienda, `/legal/devoluciones` dice «Cancelaciones, devoluciones y reembolsos» y no tiene corchetes, y `/legal/terminos?v=<versión publicada>` muestra esa versión.

**Reversa:**
- Del código de 3h: la del PR de 3k (`git revert` del merge). No deja datos que limpiar.
- De la copia legal: `0036_desactivar.sql` (3k) la vuelve a ocultar; las páginas regresan a las de hoy.

**Mercado Pago (encendido aparte, después del de la fase 3; mapa §6):**
1. Antes: la dueña da de alta el webhook `https://saskesitashop.com.mx/api/mercadopago/webhook` en su cuenta; el usuario pone `MERCADOPAGO_ACCESS_TOKEN` y `MERCADOPAGO_WEBHOOK_SECRET` en Vercel (Production) y redepliega; los Términos vigentes ya incluyen la cláusula de Mercado Pago.
2. Encender: el interruptor del panel (3j) pone `mercadopago.activo = true`.
3. Verificar (solo SELECT): `select valor from public.configuracion where clave = 'mercadopago';` → `{"activo": true}`; una compra de QA con Mercado Pago aterriza en `/pedido/<numero>` y `select resultado, procesado_ok, recibido_en from public.mp_eventos_webhook order by recibido_en desc limit 3;` muestra `confirmado | t`.
4. Reversa: el mismo interruptor en `false`. Desde ese momento nadie puede elegir Mercado Pago. Los pedidos de Mercado Pago ya creados siguen mostrando «Completa tu pago», pero «Pagar ahora» responde «El pago con tarjeta no está disponible ahora mismo. Escríbenos por WhatsApp…» y no admiten comprobante: la dueña los atiende por WhatsApp o deja que `liberar_reservas_vencidas` los cancele al pasar su `vence_en` (24 h). Si alguien ya había abierto el enlace de pago, Mercado Pago lo deja cobrar hasta `vence_en` y el webhook, que no se toca, lo confirma. Antes de apagar, para ver cuántos quedan pendientes (solo SELECT):
   ```sql
   select count(*) from public.pedidos p join public.pagos g on g.pedido_id = p.id
    where p.estado = 'pendiente_pago' and g.tipo = 'mercadopago' and g.estado = 'pendiente';
   ```

---

### Anexo I · 3i, panel de cobro (§G de la 0036)

§G son dos `create or replace` (`rechazar_revision` y `cerrar_revision_sin_aviso`, con la misma firma y los mismos permisos que en §B) que salen con la 0036 en el Paso 1: no hay paso aparte. No agregan tablas, columnas, datos ni funciones del servidor.

El panel nuevo **no se despliega antes que la 0036**: sin ella, «Comprobantes» y el detalle fallan (`Could not find the function`). Va a producción en el despliegue del runbook de 3k (Paso 4), después de aplicar la 0036 con §G (Paso 1).

*Antes (respaldo):*
1. Se cumple el Paso 0.1 de 3k: respaldo verde con datos, o respaldo manual cifrado. 3i no agrega nada.
2. Anota el id del despliegue de Vercel vigente (Production). Es el destino de la reversa.

*Después del Paso 1 de 3k (solo SELECT):* §G quedó aplicada si esto da `t` en los dos renglones:
```sql
select p.proname, position('cerrado_motivo = ''sistema''' in p.prosrc) > 0 as cierra_envio_extra
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('rechazar_revision', 'cerrar_revision_sin_aviso')
 order by 1;
```

*Verificación después del despliegue (solo SELECT y lectura en el panel):*
1. En el SQL Editor de producción:
   ```sql
   select count(distinct c.pago_id) as rondas_por_revisar
     from public.comprobantes c
     join public.pagos pg on pg.id = c.pago_id
     join public.pedidos pe on pe.id = pg.pedido_id
    where c.estado_revision = 'en_revision' and pg.estado = 'pendiente'
      and pg.tipo = 'transferencia_manual' and pe.estado <> 'cancelado';
   ```
   El contador «Comprobantes (n)» del menú y el `<title>` del panel deben mostrar el mismo número. Es lo que cuenta `v_revisiones_por_revisar` (3b): rondas abiertas en pedidos no cancelados. Se cuenta en las tablas porque la vista es `security_invoker` y en el SQL Editor `auth.uid()` es nulo. Si el número difiere en uno o dos, recarga: el conteo es de ese momento.
2. Con la sesión de la administradora, abre `/panel/validacion-pagos` y, **desde un iPhone**, una tarjeta con PDF: el PDF abre en otra pestaña. En el código fuente de la página no aparece `/storage/v1/object/sign/`.
3. Abre el detalle de un pedido con comprobante: se ven «Rondas de comprobantes», «Historial» y «N enlace(s) · M vigente(s)». No hagas ninguna acción de prueba sobre pedidos reales.
4. Con la sesión de la auxiliar, no se ven «Cerrar sin aviso», «Extender en bloque», «Corregir correo», «Cancelar lo marcado…» ni la sección «Compensaciones».

*Reversa:*
1. Vercel → Deployments → el despliegue anotado → «Instant Rollback». El código viejo sigue funcionando con la 0036 aplicada (§11 «Ventana» del spec; lo exige el mapa §7), así que no hay que tocar la base.
2. §G se queda con la 0036: G1 y G2 no se revierten aparte. Con el código viejo solo cambian dos casos: rechazar o cerrar sin aviso un cargo `envio_extra` de una preventa que ya llegó. Ese cargo se cierra en vez de quedar vivo, y es el estado correcto con cualquier versión del código. Si hubiera que quitar §G, se revierte la 0036 completa con el runbook de 3k.
3. No hay datos que revertir: 3i no escribe nada fuera de las RPC de la 0036.

### Anexo J · 3j, panel de dinero y configuración (sin SQL)

3j no tiene SQL: no hay nada que aplicar en la base. Sus pasos van dentro de los Pasos 0, 4 y 5 y de la «Reversa» de arriba.

#### Anexo J · Paso 0 · Antes (respaldo, solo lectura)

En el SQL Editor de producción, guarda el resultado (Export → CSV) de:

    select clave, valor from public.configuracion order by clave;

Es el respaldo de la configuración que el panel nuevo puede cambiar.

#### Anexo J · Paso 4 · Después del despliegue (solo lectura)

    select tabla, accion, creado_en, actor_auth_uid, datos_despues->>'clave' as clave
      from public.auditoria_pedidos
     where tabla = 'configuracion' or accion = 'REEMBOLSO_FUERA_DEL_SITIO'
     order by id desc limit 20;

Esperado: vacío hasta que alguien guarde en Configuración; después, una fila por guardado con la actora.

    select count(*) from public.terminos_versiones;

Esperado: 0 hasta que la administradora publique la versión revisada por el abogado.

#### Anexo J · Paso 4.1 · Tareas de la dueña en el panel (antes del encendido)

1. Configuración → Datos del proveedor: completo (el aviso dice «Completo para el encendido ✓»).
2. Configuración → Correos de la tienda: al menos uno, del dominio (D5).
3. Configuración → Envío desde 4 piezas: las tres paqueterías.
4. Configuración → Tiempos de entrega: las tres paqueterías y Acapulco.
5. Configuración → Datos bancarios: la CLABE real.
6. Productos: fecha estimada futura en cada preventa activa (el listado avisa cuáles faltan) y país de origen.
7. Legales → Versiones publicadas de los Términos: publicar el texto revisado por el abogado (sin corchetes;
   la casilla de la pena según la cláusula 6.9 elegida).
8. Configuración → Reglas legales: solo lo que el abogado aprobó.

#### Anexo J · Paso 5.1 · Prueba de correo

Configuración → Correos de la tienda → «Enviar prueba» y «Enviar prueba programada» (las dos deben quedar
«enviada el …» en la lista). La verificación con SELECT es la del Anexo F, «Paso 5.1».

#### Anexo J · Encendido de Mercado Pago (aparte, después del de la fase 3)

Configuración → Mercado Pago: el botón «Encender Mercado Pago» solo se habilita con las cuatro compuertas
(token y secreto en Vercel, tienda nueva encendida y Términos vigentes con la cláusula de Mercado Pago).
Reversa: el mismo lugar, «Apagar Mercado Pago» (siempre se puede); las compras ya pagadas con Mercado Pago no
cambian. Verificación (solo lectura): `select valor from public.configuracion where clave = 'mercadopago';`.

#### Anexo J · Si algo sale mal (reversa)

- El código de 3j se revierte con `git revert` del merge de su PR en `feat/fase3-pedido-confiable` (o del
  PR final en `main`); no hay SQL que deshacer.
- Si un cambio de Configuración hay que deshacerlo, lo más seguro es volver a guardarlo desde el panel (eso
  también refresca la tienda web). Si el panel no está disponible, el usuario (no un agente) restaura **una**
  clave a la vez con el valor del respaldo del Paso 0 o con `datos_antes` de la bitácora:

      -- 1) Antes (solo lectura): copia lo que hay ahora, por si hay que volver a esto.
      select clave, valor from public.configuracion where clave = '<clave>';
      -- 2) SOLO el usuario, con el respaldo del Paso 0 a la mano; debe decir «UPDATE 1»:
      begin;
      update public.configuracion set valor = '<valor del respaldo>'::jsonb where clave = '<clave>';
      select clave, valor from public.configuracion where clave = '<clave>';  -- ¿es el del respaldo?
      commit;   -- si no es, escribe rollback; en lugar de commit;

  Después refresca la caché de la tienda web (3f; antes corre `read -s CRON_SECRET` y al final `unset CRON_SECRET`, como en el Paso 5, punto 4) y revisa que responda `{"ok":true}`:

      curl -s -H "Authorization: Bearer $CRON_SECRET" https://saskesitashop.com.mx/api/cron/revalidar-config

- **Nunca** se restaura `pedido_confiable` con este paso: su reversa es `supabase/reversa/0036_desactivar.sql` (3k).

- Una versión de los Términos publicada por error **no se borra** (es inmutable): se publica la siguiente.
