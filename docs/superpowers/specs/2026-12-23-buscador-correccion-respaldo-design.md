# Diseño: buscador del panel, corregir datos de entrega y respaldo con datos

**Fecha:** 2026-12-23 · **Rama:** `feat/panel-y-respaldo` (sale de `origin/main` 38520f0)
**Estado de partida:** producción en la migración 0050, tienda apagada y sin clientas. Las migraciones de este diseño empiezan en la 0051.
**Aprobado por el usuario el 2026-12-23:**
- Parte 1: pedidos + ficha de clienta.
- Parte 2: solo la administradora.
- Parte 3: un segundo proyecto gratis de Supabase como destino de los respaldos, sin datos guardados en GitHub, y el repositorio puede seguir público.

Son tres partes independientes. Se construyen y se fusionan en un solo PR, pero cada una tiene sus propias pruebas y, si hace falta, su propia migración. Ninguna cambia cómo se cobra.

---

## Parte 1 · Buscador de pedidos y clientas, y ficha de clienta

### Para qué
Cuando una clienta escribe por WhatsApp, hoy la dueña pasa páginas de `/panel/pedidos` (25 por página, filtrables solo por estado) hasta dar con su pedido. Tampoco hay forma de ver todo lo que ha comprado una clienta. Ver en el inventario R15: FX-04/0, FX-04/1 y FX-04/3.

### Qué ve cada rol
| Rol | Caja de búsqueda | Resultados de pedidos | Resultados de clientas | Ficha de clienta |
|---|---|---|---|---|
| administradora | sí | sí | sí | sí |
| auxiliar | sí | sí | no (la sección no se pinta) | no (`requiereRol` la manda a `/panel`) |
| almacén | no | — | — | — |

Los permisos de la tabla siguen a los de hoy (`src/lib/auth/permisos.ts`: `pedidos` = administradora y auxiliar, `clientes` = administradora). La base los hace cumplir sola. Las funciones de búsqueda son `SECURITY INVOKER`, así que la RLS de 0045 decide qué filas regresan. Una auxiliar que llame a mano a la búsqueda de clientas recibe 0 filas.

### Pantallas
1. **Caja en la cabecera del panel** (layout de `/panel`), solo con el permiso `pedidos`. Es un `<form method="get" action="/panel/buscar">` con un campo `q` («Buscar pedido o clienta»). Funciona sin JavaScript.
2. **`/panel/buscar?q=…`**, con `requiereRol(["administradora","auxiliar"])`:
   - `q` vacío o de menos de 2 caracteres útiles: solo se pinta la caja con una ayuda («número de pedido, correo, nombre o teléfono»).
   - Si `q` es un número de pedido (misma regla que `_pedido_por_numero`: `^(SK-?|#)?[0-9]+$`, sin importar mayúsculas) y coincide **exactamente un** pedido no eliminado, hace `redirect` a `/panel/pedidos/<id>`.
   - Si no, pinta dos secciones:
     - **Pedidos** (hasta 30, los más recientes primero), con las columnas de `/panel/pedidos` más el nombre de quien recibe.
     - **Clientas** (hasta 30, solo la administradora): nombre, correo, teléfono, alta y número de pedidos. Cada fila enlaza a su ficha.
   - Si alguna sección llega al tope de 30, una nota pide afinar la búsqueda. Sin resultados: «No encontramos nada con "…"» y las mismas ayudas.
3. **`/panel/clientes/[id]`** (ficha), con `requiereRol(["administradora"])`. Muestra:
   - datos (nombre, correo, teléfono, cómo se registró, alta);
   - saldo a favor vigente y puntos, con las mismas lecturas que ya usa «Mi cuenta» y el panel;
   - direcciones guardadas;
   - **todos sus pedidos**: los de su cuenta (`cliente_id`) y los de invitada que coinciden por correo (sin importar mayúsculas) o por teléfono (comparando los últimos 10 dígitos). Estos últimos van marcados «como invitada».
   - No se juntan en la base: solo se muestran juntos. Un `id` que no existe da `notFound()`.
4. **`/panel/clientes`**: cada fila enlaza a la ficha. Es el único cambio a esta pantalla.

### Base de datos (migración 0051_buscador_panel.sql)
- `public.buscar_pedidos_panel(p_q text, p_limite int default 30)`, `SECURITY INVOKER`, `STABLE`. Regresa `id, numero, nombre_destinatario, email, telefono, estado, metodo_pago, total, creado_en`, excluye `eliminado_en is not null` y ordena por `creado_en desc, id desc`. Cómo coincide:
  - **Número:** si `p_q` cumple la regla de número, compara los dígitos con los del `numero`.
  - **Teléfono:** si `p_q` tiene 7 o más dígitos y casi nada más (espacios, guiones, paréntesis, `+52`), compara sus dígitos con los de `telefono` (también los últimos 10).
  - **Texto:** en otro caso, todas las palabras de `normalizar_busqueda(p_q)` deben aparecer como **prefijo** de alguna palabra del documento `normalizar_busqueda(numero || ' ' || email || ' ' || coalesce(direccion_envio->>'nombre_destinatario',''))`. Si eso no da nada, hace una segunda pasada tolerante: palabras de 4 letras o más con `word_similarity >= 0.6`, como en `buscar_catalogo`.
- `public.buscar_clientas_panel(p_q text, p_limite int default 30)`, `SECURITY INVOKER`, `STABLE`, sobre `clientes`, con la misma lógica de teléfono y texto sobre `nombre` y `email`. Regresa `id, nombre, email, telefono, creado_en, pedidos` (el conteo de los de su cuenta).
- `public.pedidos_de_clienta_panel(p_cliente_id uuid)`, `SECURITY INVOKER`, `STABLE`. Regresa los pedidos de la cuenta, más los de invitada (`cliente_id is null`) con el mismo `lower(email)` o los mismos últimos 10 dígitos de teléfono, con una columna `como_invitada boolean`.
- **Permisos:** `revoke all … from public, anon`; `grant execute … to authenticated`. La RLS hace el resto.
- **Sin índices nuevos.** Una prueba de costo siembra 5,000 pedidos y 2,000 clientas y exige menos de 150 ms por búsqueda en la pila local. Si no lo cumple, se agrega un índice de expresión en la misma migración.
- Re-ejecutable (`create or replace`), con su reversa y con los `notify pgrst` de siempre.

### Pruebas
- **Integración:**
  - todas las formas del número (`SK-00042`, `sk42`, `#42`, `42`);
  - correo completo y parcial;
  - nombre sin acentos o incompleto («ana lopez» encuentra «Ana María López»);
  - teléfono con espacios o `+52`;
  - un error de dedo en el nombre;
  - un pedido eliminado no aparece;
  - el tope de resultados;
  - pedidos de invitada en la ficha (por correo y por teléfono), sin traer los de **otra cuenta** con el mismo teléfono.
- **RLS por rol:** la auxiliar recibe 0 clientas; almacén, clienta y anónimo reciben 0 pedidos y 0 clientas.
- **E2E (administradora):**
  - buscar un número la lleva directo al detalle;
  - buscar un nombre la lleva a la lista y de ahí a la ficha;
  - la ficha muestra un pedido «como invitada».
- **E2E (auxiliar):** busca y ve pedidos, sin sección de clientas; abrir la ficha a mano la regresa a `/panel`.
- **E2E (almacén):** no ve la caja.
- Las pruebas pasan con la tienda apagada y encendida, y se agrega axe a `/panel/buscar` y a la ficha.

---

## Parte 2 · Corregir los datos de entrega de un pedido

### Para qué
Hoy solo se puede corregir el correo (`corregir_correo_pedido`). Si la clienta escribe que la dirección o el teléfono están mal, la dueña tendría que editarlos en Supabase. Ver en el inventario R15: FX-05/0.

### Reglas
- **Quién:** solo la administradora (`es_personal('{administradora}')`, si no `ROL_INSUFICIENTE`). El teléfono es el dato con que se confirma quién pide un reembolso por WhatsApp (`telefono_coincide`, 0048).
- **Cuándo:** el pedido no está eliminado, su estado es `pendiente_pago`, `por_validar`, `pagado`, `preventa_anticipo` o `en_preparacion`, y en un pedido mixto todavía no se mandó la parte de existencia (`existencia_enviada_en is null`). Si no se cumple, el código nuevo `ENTREGA_YA_NO_EDITABLE`, con el texto «Este pedido ya salió o está cerrado: sus datos de entrega ya no se pueden cambiar».
- **Qué se corrige:** `nombre_destinatario`, `calle`, `ciudad`, `estado`, `cp`, `telefono` y `punto_entrega` (este solo en contra entrega). Las demás llaves de `direccion_envio` se quedan como están.
- **Validación**, la misma que el checkout y `crear_pedido`, en la base y en la acción:
  - `calle`, `ciudad` y `cp` no vacíos; si no, `DIRECCION_REQUERIDA` (ya existe).
  - Teléfono de México de 10 dígitos (mismo criterio que `telefonoMx` y 0046); si no, el código nuevo `TELEFONO_INVALIDO`: «El teléfono debe tener 10 dígitos».
  - **Contra entrega:** el CP nuevo debe cumplir `^39[3-9]\d{2}$`; si no, `CONTRA_ENTREGA_FUERA_ZONA` (ya existe). El panel lo muestra con su propio texto: «La contra entrega solo es en Acapulco: para mandarlo a otra ciudad, cancela este pedido y que la clienta haga uno nuevo».
  - **Punto de entrega:** debe ser uno de los 4 de `PUNTOS_ENTREGA_ACAPULCO`; si no, `PUNTO_INVALIDO` (ya existe). La base los valida con la misma lista literal que `devoluciones.punto_entrega` (0036).
  - **Motivo:** de 5 a 500 caracteres; si no, el código nuevo `MOTIVO_CORRECCION_INVALIDO`: «Escribe el motivo (de 5 a 500 caracteres)».
- **Teléfono:** se corrige en los dos lugares donde vive, `pedidos.telefono` y `direccion_envio->>'telefono'`.
- **Sin cambios de dinero:** `envio_costo` no se recalcula (la tarifa es fija por paquetería y piezas, `_tarifa_envio`). «Mis direcciones» de la clienta no cambia. Los topes por teléfono no se reevalúan.
- **Sin cambios reales:** si los datos nuevos son iguales a los de hoy, regresa `sin_cambio` y no escribe nada.

### Qué hace al corregir (migración 0052_corregir_envio.sql)
`public.corregir_envio_pedido(p_pedido_id uuid, p_datos jsonb, p_motivo text)`, `SECURITY DEFINER`, `search_path` fijo, `for update`. Copia el patrón de `corregir_correo_pedido` (0036):
1. Actualiza `direccion_envio` (`||` solo con las llaves permitidas) y `telefono`.
2. Inserta en `auditoria_pedidos` con `accion = 'CORREGIR_ENVIO'`, `datos_antes` = dirección y teléfono anteriores, y `datos_despues` = los nuevos más el motivo.
3. Pone `render = null` en los avisos pendientes de ese pedido, para que vuelvan a armarse con el punto de entrega nuevo.
4. Encola un aviso nuevo, `envio_corregido`, al correo del pedido, con el `auditoria_id`.

**El correo** (`src/lib/avisos/plantillas/seguridad.ts`, sin enlace, como `correo_corregido`):
- Asunto: «Actualizamos los datos de entrega de tu pedido SK-…».
- Cuerpo:
  - la dirección nueva completa (destinatario, calle, ciudad, estado, CP y, si aplica, punto de entrega);
  - el teléfono con solo sus últimos 4 dígitos;
  - «Si tú no pediste este cambio, escríbenos por WhatsApp o desde Contacto».
- Tanto este texto como el del error de contra entrega van a la lista del abogado.

### Pantalla
- En `/panel/pedidos/[id]`, la sección «Dirección de envío» tiene un botón «Corregir». Solo aparece para la administradora y en los estados permitidos.
- El botón abre un formulario con los datos actuales y el motivo. El punto de entrega es un selector y solo aparece en contra entrega.
- `corregirEnvioAction` sigue el patrón de `corregirCorreoAction`:
  1. `exigirMismoOrigen`;
  2. RPC;
  3. `resolverRpc`;
  4. `avisarDespues`;
  5. la recarga del panel (`accion-panel`).
- La bitácora del pedido muestra «Corrigió los datos de entrega» (`resumenBitacora`).

### Pruebas
- **Integración:**
  - roles: la auxiliar, almacén y la clienta reciben `ROL_INSUFICIENTE`;
  - cada estado permitido y cada estado no permitido, incluido un mixto con la existencia ya enviada;
  - las validaciones y la contra entrega fuera de zona o con un punto inválido;
  - el teléfono cambia en los dos lugares y las demás llaves de la dirección no cambian;
  - `sin_cambio`;
  - bitácora, `render` en null y el aviso encolado;
  - `envio_costo` y el total no cambian.
- **Contrato:** la acción exige el mismo origen y traduce los errores a texto.
- **E2E (administradora):** corrige, el detalle muestra los datos nuevos, «Mi pedido» de la clienta también, y el correo llega a Mailpit con el teléfono enmascarado.
- **E2E (auxiliar):** no ve el botón.
- **E2E (pedido enviado):** no tiene botón.
- La migración es re-ejecutable, con su reversa y su runbook.

---

## Parte 3 · Respaldo diario con datos en un segundo proyecto de Supabase, con restauración probada

### Para qué
Supabase Free no guarda respaldos propios. El respaldo diario de hoy (`backup-db.yml`) solo copia la estructura, sin datos ni archivos. La versión con datos (f99085b) se apagó en 0c2b79a porque, con el repositorio público, cualquiera con cuenta de GitHub puede bajar los artefactos. Además nunca se ha probado una restauración, y el texto «Copias de seguridad: cifradas…» del Aviso de privacidad depende de esto (`pendientes_aviso_privacidad(p_respaldo_con_datos)`, 0050). Ver en el inventario R15: FX-14/1.

### Decisión
- **Destino:** un **segundo proyecto gratis de Supabase**, «saskesita-respaldos», en la misma cuenta y la misma región. Lo crea el usuario.
- Los respaldos van a un **depósito privado `respaldos`** de ese proyecto, **cifrados antes de salir del runner** (GPG AES256 con `BACKUP_PASS`).
- **En GitHub no se guarda ningún dato:** no hay `upload-artifact` con datos, y los registros solo imprimen cifras y tamaños. Así el repositorio puede seguir público y las pruebas nocturnas siguen diarias.
- **Riesgo aceptado:** misma cuenta y misma empresa. Si se pierde la cuenta de Supabase, se pierden la tienda y los respaldos. Más adelante se puede sumar una copia mensual a otro lado.

### Secretos de GitHub (los pone el usuario; Claude nunca los ve)
| Secreto | Para qué | ¿Existe hoy? |
|---|---|---|
| `SUPABASE_DB_URL` | leer la base de producción (`db dump`) | sí |
| `BACKUP_PASS` | cifrar | sí (conviene que sea la misma frase de respaldos de los scripts) |
| `PROD_SUPABASE_URL` | listar y bajar archivos de producción | nuevo |
| `PROD_SUPABASE_SERVICE_ROLE_KEY` | leer los depósitos privados de producción | nuevo |
| `RESPALDO_SUPABASE_URL` | proyecto de respaldos | nuevo |
| `RESPALDO_SUPABASE_SERVICE_ROLE_KEY` | escribir y leer en el depósito `respaldos` | nuevo |

### Qué se guarda y cómo (`respaldo-diario.yml`, que reemplaza a `backup-db.yml`)
Corre a diario (más `workflow_dispatch`), con `contents: read`, concurrencia única y la CLI de Supabase **fija en 3.5.0** (`--remote`).

1. **Base:** `roles.sql` (`--role-only`), `schema.sql` y `data.sql` (`--data-only --use-copy`).
   - Falla si `data.sql` pesa 2 KB o menos.
   - Un **inventario** `manifiesto.json` anota la fecha, `version_esquema` (leída del propio `data.sql`), las filas por tabla (contadas en los `COPY` del dump, sin otra consulta a producción) y los archivos (abajo).
2. **Archivos** de los depósitos `comprobantes`, `reembolsos`, `devoluciones` y `productos`.
   - `scripts/respaldar-archivos.mjs` (sucesor de `respaldar-comprobantes.mjs`) los lista con la service role de producción y calcula su sha256.
   - **Solo sube lo nuevo:** cada archivo se guarda cifrado como `archivos/<sha256>.gpg`, y si ya existe ese nombre no lo vuelve a subir.
   - El inventario anota `depósito/ruta → sha256 y tamaño`.
   - Cada archivo pesa 5 MiB o menos, así que no choca con el tope de 50 MB del plan gratis.
3. **Paquete de la base:** roles, esquema, datos e inventario, en `tar.gz`, cifrado y subido como `base/AAAA-MM-DD-HHMM.tar.gz.gpg`.
   - Si pasa de 45 MB, falla con un mensaje claro: habrá que partirlo, y es un problema de cuando la tienda sea mucho más grande.
   - El inventario va además aparte y cifrado en `indices/AAAA-MM-DD-HHMM.json.gpg`, para la limpieza.
4. **Comprobación:**
   - vuelve a bajar el paquete recién subido, lo descifra y lista el `tar` (como `lib-prod.sh`);
   - comprueba que todos los `sha256` del inventario existan en `archivos/`.
5. **Limpieza:** borra los `base/` e `indices/` de más de 90 días, y los `archivos/<sha>.gpg` que no aparecen en ningún índice de los últimos 90 días.
6. **Para que el proyecto gratis no se pause** por falta de uso, la corrida diaria lo usa. Al construirlo se verifica en la documentación de Supabase qué cuenta como uso; si las subidas no bastan, se agrega una consulta mínima.
7. **Primera corrida:** si el depósito `respaldos` no existe, lo crea privado.

### Prueba semanal de restauración (`probar-restauracion.yml`)
Corre una vez por semana (más `workflow_dispatch`) en un runner de GitHub:
1. Baja el `base/` más reciente. **Falla si tiene más de 36 horas.**
2. Lo descifra y levanta Supabase local con la misma CLI fija.
3. Restaura roles, esquema y datos (los datos con `session_replication_role = replica`).
4. Compara:
   - las filas por tabla contra el inventario, que deben ser idénticas;
   - `version_esquema`;
   - y corre `supabase/snippets/invariantes_pedido_confiable.sql`, que debe salir vacío.
5. Baja todos los `archivos/<sha>.gpg` del inventario, los descifra, comprueba su sha256 y los sube al storage local con `upsert`. Comprueba que cada objeto del inventario se pueda leer.
6. **Solo imprime cifras.** Si algo falla, el workflow falla y GitHub le manda un correo al usuario.

### Restauración de verdad (`.superpowers/scripts/restaurar-respaldo.sh`, la corre el usuario, bash 3.2)
**Modos:**
- **`revisar` (por omisión):** baja un respaldo (el último o el de una fecha), lo descifra y lo restaura en una base de prueba **local** para revisarlo. No toca nada remoto.
- **`restaurar`:** lo mismo, pero hacia un proyecto destino, normalmente un proyecto nuevo de Supabase si se perdió el original.
  - Pide el URI de su base y su service role sin mostrarlos, y la frase.
  - Exige escribir `RESTAURAR`.
  - Restaura base y archivos y verifica contra el inventario.

Usa `lib-prod.sh` (claves por `PGPASSWORD` y lectura sin eco, limpieza de lo que quede en claro). Claude lo prueba solo contra la pila local.

### Lo que cambia en las pruebas y documentos del repositorio
- `tests/unit/respaldo-workflow.test.ts` se reescribe para la regla nueva:
  - ningún `upload-artifact` sube datos;
  - todo lo que sube al proyecto de respaldos lleva `.gpg`;
  - los cuatro depósitos;
  - 90 días;
  - la CLI fija;
  - `probar-restauracion.yml` existe y falla con más de 36 h.
- **Integración local:** `respaldar-archivos.mjs` contra la pila local, usando un depósito de la misma pila como «proyecto de respaldos». Comprueba que solo sube lo nuevo, que descifra igual y que la limpieza respeta lo que siguen pidiendo los índices.
- **Restauración:** se prueba restaurando un respaldo de la pila local en un Postgres aparte, desechable y en otro puerto, nunca en los de otros proyectos.
- **Runbook nuevo** `docs/runbooks/respaldo.md`: qué se guarda, dónde, cómo restaurar y qué hacer si llega el correo de falla.
- **Aviso de privacidad:** cuando la prueba de restauración salga en verde dos semanas seguidas, el punto de respaldo de `pendientes_aviso_privacidad` puede darse por cumplido en la Etapa B. El texto final («cifradas, en un proyecto aparte del mismo proveedor, se borran a los 90 días») lo revisa el abogado.

### Lo que hace el usuario (se le da paso a paso en el chat)
1. Crear el proyecto gratis «saskesita-respaldos» en Supabase, en la misma región.
2. Agregar en GitHub los 4 secretos nuevos y confirmar `BACKUP_PASS`.
3. Correr a mano `respaldo-diario.yml` y luego `probar-restauracion.yml`, y avisar si salen en verde.

---

## Fuera de este diseño
- Unir de verdad los pedidos de invitada a la cuenta de la clienta.
- Editar los datos de una clienta desde el panel.
- Buscar por producto.
- Recalcular el envío.
- Una copia de los respaldos fuera de Supabase.
- Restaurar solo una tabla.

## Producción
- **0051 y 0052:** van con el mismo esquema de la cadena anterior: respaldo previo, previas, aplicar, verificar y reversa, con scripts que corre el usuario. Esto incluye el respaldo previo con archivos de los 4 depósitos.
- **El respaldo nuevo:** no necesita migración, solo los workflows, los secretos y su primera corrida.
- Claude nunca se conecta a producción ni al proyecto de respaldos.
