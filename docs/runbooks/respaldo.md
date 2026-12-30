# Respaldo diario con datos (Parte 3)

Diseño: `docs/superpowers/specs/2026-12-23-buscador-correccion-respaldo-design.md` (Parte 3). Reemplaza a
`backup-db.yml`, que solo guardaba el esquema (sin datos).

## Qué se respalda, dónde y cuándo

- **Todos los días a las 08:00 UTC** (≈ 2:00 a. m. de la Ciudad de México) corre en GitHub Actions
  **«Respaldo diario»** (`.github/workflows/respaldo-diario.yml`).
- Todo va **cifrado** con la contraseña `BACKUP_PASS` (GPG AES256) **antes de salir** del servidor de GitHub, al
  depósito privado `respaldos` del proyecto de Supabase **«saskesita-respaldos»** (un segundo proyecto gratis,
  aparte del de la tienda web):
  - `base/AAAA-MM-DD-HHMM.tar.gz.gpg`: la base completa (roles, esquema, políticas y disparadores de `auth` y
    `storage`, las tareas de pg_cron, y datos: también las cuentas de Auth y las filas de Storage) con su
    inventario (`manifiesto.json`: filas por tabla, `version_esquema`, las tareas de pg_cron, los nombres de los
    secretos de Vault y la lista de archivos con su sha256). De Vault **solo** se guardan los nombres, nunca los
    valores.
  - `indices/AAAA-MM-DD-HHMM.json.gpg`: el mismo inventario, aparte.
  - `archivos/<sha256>.gpg`: cada archivo de los depósitos `comprobantes`, `reembolsos`, `devoluciones`,
    `productos` y `mensajes` (las fotos del chat), **una sola vez** (si no cambia, no se vuelve a subir).
- En GitHub **no se guarda ningún dato**: ni artefactos ni caché. Los registros (que son públicos) solo muestran
  cifras y tamaños.
- Al final se borra lo de **más de 90 días** (el respaldo más reciente nunca se borra) y los archivos que ya no
  pide ningún respaldo vigente.
- **Los lunes a las 11:00 UTC** corre **«Probar restauración»** (`.github/workflows/probar-restauracion.yml`): baja
  el respaldo más reciente, lo restaura en una Supabase vacía dentro de GitHub (las tareas de pg_cron quedan
  pausadas: ahí no corren), compara filas, `version_esquema`, políticas, disparadores, tareas de pg_cron e
  invariantes, restaura los archivos y los lee de vuelta. El resumen de la corrida dice cuántas tareas de pg_cron
  se restauraron.
- Cada corrida hace además una consulta mínima al proyecto de respaldos (el «pulso»): el plan gratis pausa un
  proyecto que pasa una semana sin uso de su base.

## Cómo te enteras si algo falla

GitHub manda un correo a la cuenta dueña del repositorio cuando una de estas corridas sale en rojo. Abre el
enlace del correo y mándaselo a Claude. Para correrlas a mano: en GitHub, pestaña **Actions** → elige
«Respaldo diario» o «Probar restauración» → **Run workflow**.

## Los secretos

En GitHub → **Settings → Secrets and variables → Actions**:

| Secreto | Qué es | Cuidado |
| --- | --- | --- |
| `SUPABASE_DB_URL` | La cadena de conexión de la base de la tienda web («Session pooler», con la contraseña) | Si cambias la contraseña de la base, actualízala aquí el mismo día |
| `BACKUP_PASS` | La contraseña con la que se cifra todo (12 caracteres o más) | **No la cambies.** Los archivos ya guardados se reutilizan; con otra contraseña no se podrían abrir. Si hay que cambiarla, avísale a Claude antes |
| `PROD_SUPABASE_URL` | La Project URL de la tienda web (`https://<referencia>.supabase.co`) | |
| `PROD_SUPABASE_SERVICE_ROLE_KEY` | La clave `service_role` de la tienda web (solo lee los cinco depósitos) | |
| `RESPALDO_SUPABASE_URL` | La Project URL de «saskesita-respaldos» | Nunca la misma que la de la tienda web (el respaldo se niega) |
| `RESPALDO_SUPABASE_SERVICE_ROLE_KEY` | La clave `service_role` de «saskesita-respaldos» | |

Guarda `BACKUP_PASS` también en tu gestor de contraseñas: sin ella ningún respaldo se puede abrir.

## Si «Respaldo diario» sale en rojo

Mira qué paso quedó en rojo:

- **Revisar los secretos…**: falta un secreto, `BACKUP_PASS` es corta, las dos Project URL son la misma o
  `SUPABASE_DB_URL` es el de «Transaction pooler» (puerto 6543; va el de «Session pooler», puerto 5432). El mensaje
  dice cuál; corrígelo en GitHub y córrelo a mano.
- **Volcar la base de producción…**: casi siempre es la contraseña de `SUPABASE_DB_URL` (¿cambió?) o un problema
  de Supabase. Córrelo a mano una vez; si vuelve a fallar, avísale a Claude.
- **Archivos de los cinco depósitos…**: si el mensaje habla del depósito «respaldos» o de «el respaldo», el
  problema es del proyecto de respaldos: revisa `RESPALDO_SUPABASE_URL` y su clave, y que «saskesita-respaldos» no
  esté pausado (en su página de Supabase sale el botón para reanudarlo); el paso «Pulso…» lo avisa antes, en
  amarillo. Si dice que otro depósito no existe en el origen o que la clave no sirve, revisa
  `PROD_SUPABASE_SERVICE_ROLE_KEY`. Si dice que el depósito «mensajes» no existe en el origen, el código del chat se
  publicó sin la 0053: no lo vuelvas a correr y avísale a Claude. Si solo «algunos archivos no se pudieron bajar», la base sí quedó respaldada
  y el paso «¿Faltaron archivos?» sale en rojo al final: córrelo a mano; si se repite, avísale a Claude.
- **Armar y cifrar el paquete…**: «pesa 2 KB o menos» (el volcado salió vacío) o «pasa de 47185920 bytes» (el
  paquete ya no cabe en el límite de 50 MB por archivo del plan gratis): avísale a Claude.
- **Subir el paquete…** o **Comprobar lo subido…**: revisa `RESPALDO_SUPABASE_URL` y su clave, y que el proyecto
  «saskesita-respaldos» no esté pausado (en su página de Supabase sale un botón para reanudarlo). También puede
  ser que el proyecto de respaldos se quedó sin espacio (1 GiB del plan gratis). Si no es nada de eso, avísale a
  Claude: este paso también falla si el paquete bajado no es igual al que se subió, si `BACKUP_PASS` no lo abre o
  si faltan archivos en el respaldo.
- **Limpiar lo de más de 90 días**: si sale en rojo, avísale a Claude. El aviso de que ya usa más de 800 MiB de
  1 GiB sale en amarillo en este paso y no deja la corrida en rojo (GitHub no manda correo por él): si lo ves al
  abrir una corrida, avísale a Claude.

## Si «Probar restauración» sale en rojo

- **«el respaldo más reciente (…) tiene … horas: más de 36»**: el respaldo diario no está corriendo. Mira la
  pestaña Actions: si «Respaldo diario» está en rojo, sigue la sección anterior; si dice que está desactivado,
  actívalo (GitHub apaga los programados de un repositorio público tras 60 días sin actividad).
- **Restaurar la base…** con **salida 3** («faltan columnas de auth o storage»): la Supabase de prueba es más
  vieja que la de producción; hay que subir la versión fija de la CLI (3.5.0) en los workflows. Avísale a Claude.
- **Salida 4** («no cuadra con el inventario»): el respaldo está incompleto o la restauración perdió algo
  (también si dice «✗ falta la tarea …» de pg_cron). Avísale a Claude **ese mismo día**.
- **Salida 5** («Invariantes: …»): la restauración cuadra, pero los datos de la tienda web ya traían un pedido
  descuadrado. Avísale a Claude con las líneas «Invariantes».
- **Restaurar los archivos…**: falta un archivo en el respaldo o no se lee igual. Avísale a Claude.

## Revisar un respaldo en tu Mac

Para ver con tus ojos que un respaldo sirve (Docker Desktop abierto):

```bash
bash /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/restaurar-respaldo.sh revisar
```

Te pide la Project URL y la clave `service_role` de «saskesita-respaldos» y la contraseña de los respaldos.
Restaura el más reciente en una Supabase de prueba en tu Mac (con las tareas de pg_cron pausadas), imprime
cifras, la baja y borra todo lo temporal. No toca la tienda web. Para uno anterior agrega su nombre (hora UTC): `… revisar 2026-12-23-0800`.

## Restaurar de verdad

Solo si la base de la tienda web se perdió o se dañó. **Antes, habla con Claude.**

1. Crea un proyecto **nuevo** en Supabase (misma región), sin nada. Si el proyecto de la tienda web todavía
   existe, el plan gratis no deja crear un tercero: NO pauses ni borres «saskesita-respaldos» (de ahí sale el
   respaldo); Claude te dice si conviene pasar a Pro un mes o dejar vacío el de la tienda.
2. Corre:

   ```bash
   bash /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/restaurar-respaldo.sh restaurar
   ```

   Pide los datos del proyecto de respaldos, el URI («Session pooler») y la contraseña de la base del proyecto
   nuevo, su Project URL y su clave `service_role`. Se niega si el destino tiene tablas o si es el proyecto de
   respaldos. Escribe `RESTAURAR` para seguir. La base va en una sola transacción, con las tareas de pg_cron
   pausadas mientras se compara con el inventario; si cuadra, vuelven a activarse las que estaban activas en la
   tienda. Luego se suben los archivos. Al final imprime, en «Vault: …», los comandos para crear los secretos de
   Vault.
3. Haz lo de la sección siguiente.

## Después de restaurar

Las **tareas de pg_cron** de la tienda (liberar reservas, recordatorios, avisos, resumen de retrasos,
mantenimiento, vencer anticipos y las que haya) **se restauran solas**: llegan pausadas, se comparan con el
inventario y, si todo cuadra, se vuelven a activar las que estaban activas (la salida dice «Volví a activar…»).
No hay que hacer nada con ellas. Si la salida dice que **se quedaron pausadas** (la base no cuadró, no se pudo
terminar de comparar o no se pudieron activar), no las actives por tu cuenta: avísale a Claude con esa salida.

Lo que el respaldo **no** trae:

- **Los dos secretos de Vault.** Vault guarda sus valores cifrados con una llave propia de cada proyecto: aunque
  viajaran, el proyecto nuevo no los podría abrir, y el respaldo no guarda claves. En el SQL Editor del proyecto
  nuevo, en una consulta nueva, pon cada valor en lugar de `<valor>` y ejecuta (son los mismos comandos que
  imprime `restaurar-respaldo.sh restaurar` en «Vault: …»):

  ```sql
  select vault.create_secret('<valor>', 'saskesita_cron_secret');
  select vault.create_secret('<valor>', 'saskesita_url_avisos');
  ```

  - `saskesita_cron_secret`: el mismo valor que `CRON_SECRET` en Vercel (Settings → Environment Variables,
    Production; también está en tu gestor de contraseñas).
  - `saskesita_url_avisos`: la dirección de los avisos de la tienda web,
    `https://<dominio de la tienda web>/api/avisos/procesar`.

  Después borra la consulta del editor (los valores no deben quedar guardados). Para revisar, sin ver valores:
  `select name from vault.secrets order by name;` debe mostrar los dos nombres. Hasta crearlos, los avisos
  automáticos no salen: si hay correos pendientes, a la media hora el panel avisa
  «Hay correos sin enviar desde hace más de 30 minutos.». Para confirmar que es por los secretos, en el SQL Editor:
  `select creado_en from public.procesos_incidencias where error = 'FALTAN_SECRETOS_VAULT' order by 1 desc limit 5;`
  (si salen renglones de los últimos minutos, todavía faltan).
- La configuración de Auth (URL del sitio, redirecciones, correo SMTP y plantillas).
- Las claves del proyecto nuevo en Vercel (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` y
  `SUPABASE_SERVICE_ROLE_KEY`) y volver a publicar.
- Los secretos `SUPABASE_DB_URL`, `PROD_SUPABASE_URL` y `PROD_SUPABASE_SERVICE_ROLE_KEY` de GitHub, con los del
  proyecto nuevo.
- El historial de migraciones (`supabase_migrations`): avísale a Claude antes de la próxima migración.

## Límites del plan gratis

- 1 GB de almacenamiento por proyecto y 50 MB por archivo: el paquete de la base se detiene antes de 45 MiB y la
  limpieza avisa al pasar de 800 MiB.
- Un proyecto gratis se pausa tras una semana sin uso de su base: el pulso diario lo evita. Si llega un correo de
  Supabase diciendo que lo va a pausar, avísale a Claude.
- Cada cuenta tiene 2 proyectos gratis: la tienda web y «saskesita-respaldos».

## Riesgos aceptados

- El respaldo vive con el mismo proveedor (Supabase), en otro proyecto: si se pierde la cuenta, se pierden los
  dos. Está cifrado, y la contraseña solo la tienes tú y GitHub.
- Hasta 24 horas de datos se pueden perder (un respaldo al día).
- Si cambia `BACKUP_PASS` sin avisar, los respaldos viejos ya no se pueden abrir con la nueva.

## Aviso de privacidad

Después de dos semanas en verde de los dos workflows, el Aviso de privacidad puede decir (texto para el abogado):
«Guardamos copias de seguridad cifradas de la información de la tienda, en un proyecto aparte del mismo
proveedor; se borran a los 90 días.»
