# Antes de encender · guía de producción de las migraciones 0045 a 0050

Es la única guía de la cadena «antes de encender» (rama `fix/antes-de-encender`, un solo PR en borrador). Cada migración tiene su sección con lo que hace, las lecturas previas, la verificación y la reversa. Al final está la lista de la Etapa B.

- **Quién la corre:** el usuario, con un solo script, `.superpowers/scripts/antes-de-encender.sh`. Hace el respaldo, las previas, la aplicación y la verificación de cada migración, en orden, y se detiene en el primer fallo. Lo escribe y lo ensaya en local el bloque B7. Claude no se conecta a producción. Las consultas de esta guía son las que corre ese script; también sirven a mano en el SQL Editor de Supabase y son de solo lectura, salvo donde se diga otra cosa.
- **Orden:** primero el SQL y después el código. El PR se fusiona una sola vez, después de verificar la 0050.
- **Hoy:** en producción solo hay una administradora, no hay clientas y la tienda web sigue apagada. `version_esquema()` se queda en 36: ninguna migración de la cadena enciende nada.

---

## El script `antes-de-encender.sh`

Está en `.superpowers/scripts/`, fuera del repositorio, como `etapa-a.sh`. Corre en la Terminal de la Mac (bash 3.2). Se puede volver a correr: salta lo que ya quedó verificado.

- **`bash antes-de-encender.sh plan`:** dice qué haría hoy. No se conecta a la base ni cambia nada; solo lee el PR en GitHub.
- **`bash antes-de-encender.sh`:** corre la cadena.
  - **Antes de tocar la base**, mientras falte alguna de las 6, revisa el PR en GitHub: que su último commit sea el revisado (el número y el commit están en `.superpowers/estado/cadena-revisada.txt`), que su base sea `main`, que todos sus checks estén en verde (incluido «Build, tipos y lint») y que no tenga conflictos. Si algo no cuadra, se detiene antes del primer respaldo. Así no queda la cadena aplicada a medias con el merge detenido: con la 0048 aplicada y el código viejo publicado fallan 3 acciones del panel, y con la 0050, el formulario del boletín.
  - Pide una sola vez la cadena de conexión, la contraseña de la base y la de los respaldos. Si las 6 ya están verificadas y solo falta el merge o la publicación, no pide los datos de acceso: ya no toca la base.
  - **Revisión previa (solo lectura).** Antes del primer respaldo y del primer APLICAR, mientras falte alguna de las 6, revisa lo que detendría la cadena a la mitad. Si algo no cuadra, se detiene sin cambiar nada, dice en palabras qué encontró y en qué migración, y deja el informe en el Escritorio (`antes-de-encender-revision-….txt`). Revisa, en este orden:
    1. **Lo que las migraciones esperan encontrar**, con las lecturas de `.superpowers/prod/antes-de-encender/revision-previa/` (las arma `cadena/lecturas.mjs` con las previas de cada sección):
       - las funciones que redefine cada migración pendiente, con el md5 normalizado de su cuerpo (las previas «Las funciones que la 00NN redefine» de la §0046 a la §0050). Revisa las que ya deben estar como las espera su migración: las que ninguna migración de la cadena todavía pendiente cambia antes. Las otras las revisan las previas de su migración, cuando le toca;
       - lo de antes de la cadena que piden las previas a) «Lo que la 00NN necesita» de la §0046 a la §0050 (`11-necesita-de-antes`, copiadas tal cual): claves de `plazos`, funciones, tablas, columnas y políticas. Con el mismo filtro: deja fuera lo que crea antes una migración de la cadena todavía pendiente. Si faltara algo, la cadena se detendría a la mitad, con la 0045 o la 0046 ya aplicadas; así se detiene antes del primer respaldo y dice qué falta y qué migración lo pide;
       - mientras falte la 0048, los nombres de los tres CHECK de la 0036 que la 0048 cambia por su nombre (su previa d);
       - mientras falte la 0049, el CHECK `compensaciones_descarte_motivo_check` de la 0036, que la 0049 lee y cambia por su nombre (la primera columna de su previa d).
    2. **Los pedidos.** Lista los que hay: solo el número, estado, fecha y total, nunca el correo, el teléfono, el nombre ni la dirección. Producción no tiene clientas: los que haya son de demostración (#1001 a #1005 de `0003_seed.sql`) o de prueba (SK-…). Si hay alguno, ofrece borrarlos antes de la cadena con `limpiar-pedidos.sh` (abajo, «Limpieza de los pedidos de prueba»). Es lo único de la revisión previa que escribe en la base, y solo si escribes «BORRAR <n>», con n el número de pedidos que listó. Cualquier otra respuesta lo detiene sin cambiar nada.
    3. **Los datos**, ya sin los pedidos de prueba:
       - las invariantes del dinero (`invariantes_pedido_confiable.sql`, la copia fijada que vale para la última migración aplicada; antes de la 0045, la de `main`). Las verificaciones de la 0045 a la 0049 las corren y esperan **vacío**;
       - mientras falte la 0048, los pedidos en camino, las bonificaciones viejas y los rechazos por pieza usada (su previa c, que espera `0|0|0`).
  - Por cada migración, de la 0045 a la 0050, corre `aplicar-00NN.sh` con `respaldo`, `previas` y `aplicar`, los tres del mismo día. `aplicar` termina con la verificación y deja la marca `00NN-verificada`.
  - Con la 0050 verificada, fusiona el PR con `fusionar-cadena.sh` (hay que escribir FUSIONAR). Toma el número del PR de `gh pr view fix/antes-de-encender`.
  - Espera a que Vercel publique y revisa `/api/health`.
  - Hace las comprobaciones de despliegue, de solo lectura. `/boletin/baja/00000000-0000-4000-8000-000000000000` muestra la confirmación de la baja; es un código que no existe, así que no da de baja a nadie. `/login?error=auth` muestra el aviso del enlace vencido.
  - Deja la marca `antes-de-encender-publicada`.
  - Se detiene en el primer ALTO.
- **`bash antes-de-encender.sh reversa`:** primero el código: si el PR ya se fusionó, su «Revert» tiene que estar publicado; el script pide LISTO una sola vez para toda la cadena. Después corre las reversas de la 0050 a la 0045. Cada una:
  - exige la tienda apagada (si ya se encendió, primero `aplicar-0036.sh apagar`);
  - exige que la siguiente ya esté revertida;
  - corre las lecturas que la detienen (la «Reversa» de cada sección);
  - saca su versión del historial de migraciones en la misma transacción;
  - termina con la verificación tras la reversa.

**Candados de cada `aplicar-00NN.sh`:**

- la marca de la migración anterior verificada (la 0045 pide `0043-0044-verificada`);
- la tienda apagada (`pedido_confiable.activo = false`);
- el PR de `fix/antes-de-encender` sin fusionar;
- el respaldo y las previas de hoy;
- la huella SHA-256 de las copias fijadas en `.superpowers/prod/00NN/`: la migración, su reversa y `funciones.md5`. `ORIGEN.txt` dice de qué commit sale cada una: el último que cambió su archivo de origen en la rama (la migración, la reversa o, para `funciones.md5`, esta guía).

**Qué revisa:**

- Las previas y la verificación son las consultas de esta guía, cada una con su «Esperado». Están copiadas tal cual en `.superpowers/prod/00NN/`, en `previas/`, `verificar/`, `reversa-previas/` y `reversa-verificar/`.
- La previa b de cada sección revisa el historial con la regla «max de 4 dígitos | max de las largas» (la 0033 está registrada como `20261003004736`).
- La «Huella por función» de cada sección está además en `funciones.md5`: el md5 del cuerpo de cada función que la migración crea o redefine y sus atributos: security definer, volatilidad, `search_path`, lenguaje, `strict`, lo que devuelve y los argumentos (con sus valores por omisión). El script la revisa antes que las otras lecturas.
- En la 0049, si la previa d cuenta compensaciones «si_viene_con_fecha», queda anotado y la verificación 1 acepta el CHECK nuevo `NOT VALID`. Con esa anotación, la verificación exige además que el CHECK nuevo exista y siga `NOT VALID`.

**Ensayo en local (lo hace Claude).** `.superpowers/scripts/pruebas/probar-antes-de-encender.sh` corre sobre la pila local en 0044 (`npx supabase db reset --version 0044`), con `gh` y `curl` falsos. Parte de la semilla, igual que producción (los pedidos #1001 a #1005), y le agrega pedidos de prueba como los de producción (`pruebas/pedidos-de-prueba.sql`): uno con preventa y saldo a favor usado, uno pagado con cupón que dio puntos (y después se canjearon) y uno cancelado con su compensación y su saldo a favor. Solo registra la 0033 como `20261003004736`, como en producción. Prueba lo siguiente:

- el plan, sin conectarse a la base;
- que el PR cambiado, con un check en rojo o con conflictos detiene la cadena antes de tocar la base;
- los candados;
- que una copia alterada se detiene;
- que la previa b ve una versión larga nueva;
- que `funciones.md5` coincide con las migraciones, también en los atributos;
- que la revisión previa se detiene sin cambiar nada si una función que espera una migración pendiente tiene otro cuerpo, si falta uno de los tres CHECK de la 0048, si el CHECK de la 0036 que lee la 0049 no está con su nombre o si falta algo de antes de la cadena que pide una previa a) (una clave de `plazos` de la 0047, una tabla de la 0050);
- que los pedidos de prueba traen todo lo que la limpieza recorre: además de los tres de arriba, una preventa vencida (su compensación con su renglón) y un pedido con cupón devuelto por revocación (la devolución y su compensación, que se nombran una a la otra; la CLABE; un código de «Mi pedido»; una incidencia). Se crean con la sesión en UTC+14 y, en la base en 0050, en UTC−12: las fechas que capturan son las de la Ciudad de México, así que el ensayo pasa a cualquier hora;
- que la lista de pedidos no trae datos personales, que antes de «BORRAR <n>» dice lo que recalcula y que cualquier respuesta que no sea «BORRAR <n>» detiene la cadena sin cambiar nada;
- que un pedido nuevo entre la lista y el borrado da `LIMPIEZA_CAMBIO`, y un `stock_reservado` descuadrado de antes, `LIMPIEZA_INCOMPLETA`: en los dos, «NO se borró nada» y los datos quedan iguales;
- la corrida completa: con «BORRAR <n>» borra los pedidos (con el respaldo antes), deja el catálogo, las cuentas y la configuración como estaban, recalcula los puntos, los usos de los cupones (también el del pedido devuelto, que tiene `credito_devuelto`) y `stock_reservado`, y la cadena sigue;
- que una segunda corrida no hace nada, y que sin la marca de publicada no pide los datos de acceso;
- que una comprobación de despliegue que falla detiene la cadena;
- que la reversa con la tienda encendida se detiene, y la reversa de la 0050 a la 0045 con un solo LISTO y la vuelta. Deja la misma huella por función de todo `public`.
- el candado de `aplicar-0036.sh encender`;
- la 0049 con una compensación «si_viene_con_fecha» de verdad: las previas lo anotan, la 0049 deja el CHECK `NOT VALID` y la verificación lo acepta; si el CHECK ya está validado o no está, se detiene;
- la limpieza en una base con la cadena (0050): también borra cómo se usó el saldo a favor (`saldo_consumos`) y su verificación cuadra con las invariantes de la 0050.

`cadena/lecturas.mjs` arma desde esta guía las lecturas de `prod/` (también las de la revisión previa y las de la limpieza). `cadena/fijar.mjs` fija las copias desde la rama. Los dos tienen un modo `revisar`.

---

## Limpieza de los pedidos de prueba

La corre `antes-de-encender.sh` en la revisión previa, si hay pedidos en la base. También sirve suelta: `bash limpiar-pedidos.sh listar` (solo lectura) y `bash limpiar-pedidos.sh limpiar`. Está en `.superpowers/scripts/`. Sus lecturas y la copia fijada de `saskesita/supabase/snippets/limpiar_pedidos_de_prueba.sql` (con su sha256 en el script, como las demás) están en `.superpowers/prod/limpiar-pedidos/`.

Producción no tiene clientas: los pedidos que haya son de demostración (#1001 a #1005 de `0003_seed.sql`) o de prueba (SK-…). Si se quedan, la cadena puede detenerse a la mitad: las invariantes del dinero de la 0045 a la 0049 esperan vacío y la previa c de la 0048, `0|0|0`. Borrarlos no es un DELETE simple: los triggers `trg_impedir_borrado_*` de pedidos, pagos, comprobantes, compensaciones y devoluciones lo impiden, y cada pedido deja pagos, puntos, saldo a favor y existencias apartadas.

**Cómo corre:**

1. Exige la tienda apagada y muestra los pedidos (lectura a) y lo que cuelga de ellos (lectura b).
2. Dice lo que va a borrar y lo que recalcula («No borro productos, cuentas ni configuración. Solo recalculo los puntos de las cuentas que ganaron o gastaron puntos con estos pedidos (pueden quedar en negativo), los usos de los cupones y las piezas que esos pedidos tenían apartadas.») y pide escribir «BORRAR <n>», con n el número de pedidos de la lista. Cualquier otra respuesta: ALTO sin cambiar nada.
3. Hace el respaldo del día (roles, esquema y datos, cifrado), si todavía no hay uno de hoy.
4. Corre la copia fijada en UNA transacción (`psql --single-transaction -v ON_ERROR_STOP=1`). Si en ese momento ya no hay exactamente n pedidos, se cae con `LIMPIEZA_CAMBIO` y no cambia nada. Antes del commit revisa que no quede ningún pedido ni nada que los nombre, que `stock_reservado` cuadre y que los cinco candados estén puestos; si no, se cae con `LIMPIEZA_INCOMPLETA` y tampoco cambia nada.
5. Termina con la verificación (abajo) y las invariantes del dinero (la copia que vale para la última migración aplicada), y deja la marca `limpiar-pedidos-hecha`.

**Qué borra:** solo lo ligado a esos pedidos, con DELETE dirigidos (nunca `TRUNCATE … CASCADE`, que vacía tablas enteras y las que dependen de ellas):

- los pagos y sus comprobantes, las compensaciones (con sus renglones y cuentas) y las devoluciones;
- los avisos de esos pedidos, los accesos y códigos de «Mi pedido» y las incidencias de los procesos;
- el saldo a favor nacido de esos pedidos (desde la 0046, también cómo se usó) y sus movimientos de puntos;
- los pedidos, con sus renglones.

Los `trg_impedir_borrado_*` se apagan solo dentro de esa transacción y se vuelven a poner antes del commit.

**Qué recalcula:** los puntos de las cuentas afectadas (se les quita lo que esos pedidos les dieron o quitaron), los usos de los cupones que usaron, recontados contra los pedidos que quedan (ninguno: quedan en 0), y `stock_reservado` de las variantes que apartaban: sin pedidos, nada queda apartado. Los usos no se fían de `credito_devuelto`: la preventa vencida y la devolución recibida lo ponen sin devolver el uso del cupón.

**Qué no toca:** el catálogo (productos, variantes, `stock_actual` y los movimientos de inventario, que quedan sin pedido), las cuentas y la configuración. La bitácora de los pedidos (`auditoria_pedidos`) se queda y además anota lo que se borró. Borrar el resto de los datos de prueba es el punto 7 de la Etapa B. Tampoco toca los archivos de los comprobantes, reembolsos y devoluciones en el almacenamiento: desde SQL no se borran. La lectura 4 dice cuántos quedan para la Etapa B.

**Lo que queda distinto en las cuentas de prueba:**

- Si una cuenta canjeó puntos ganados con esos pedidos, el canje y su saldo a favor se quedan, y sus puntos pueden quedar en negativo: son puntos canjeados de pedidos que ya no existen. La lectura 4 cuenta esas cuentas.
- El saldo a favor que no nació de un pedido (por ejemplo, el de un canje) y que esos pedidos usaron no se devuelve: en la base en 0044 no queda registro de cuánto usó cada pedido.

Las dos cosas son de cuentas de prueba y se van con el punto 7 de la Etapa B.

### Lecturas antes de borrar (solo lectura)

**a) Los pedidos.** Solo el número, el estado, la fecha y el total: nunca el correo, el teléfono, el nombre ni la dirección.

```sql
select numero, estado, (creado_en at time zone 'America/Mexico_City')::date as fecha, total
  from public.pedidos
 order by creado_en, numero;
```

**b) Lo que cuelga de ellos.** Informativa: lo que la limpieza va a borrar o recalcular.

```sql
select (select count(*) from public.pagos) as pagos,
       (select count(*) from public.comprobantes) as comprobantes,
       (select count(*) from public.compensaciones) as compensaciones,
       (select count(*) from public.devoluciones) as devoluciones,
       (select count(*) from public.avisos where pedido_id is not null) as avisos_de_pedidos,
       (select count(*) from public.saldos_a_favor where pedido_origen_id is not null) as saldos_nacidos_de_pedidos,
       (select count(distinct cliente_id) from public.movimientos_puntos where pedido_id is not null) as cuentas_con_puntos_de_pedidos,
       (select count(distinct variante_id) from public.pedido_items) as variantes_en_pedidos;
```

### Verificación (solo lectura)

**1. Sin pedidos ni nada que cuelgue de ellos.** Esperado: `0|0|0|0|0|0|0|0|0`.

```sql
select (select count(*) from public.pedidos) as pedidos,
       (select count(*) from public.pedido_items) as renglones,
       (select count(*) from public.pagos) as pagos,
       (select count(*) from public.comprobantes) as comprobantes,
       (select count(*) from public.compensaciones) as compensaciones,
       (select count(*) from public.devoluciones) as devoluciones,
       (select count(*) from public.avisos where pedido_id is not null)
         + (select count(*) from public.pedido_accesos)
         + (select count(*) from public.codigos_acceso)
         + (select count(*) from public.procesos_incidencias where pedido_id is not null) as avisos_accesos_e_incidencias,
       (select count(*) from public.saldos_a_favor where pedido_origen_id is not null) as saldos_nacidos_de_pedidos,
       (select count(*) from public.movimientos_puntos where pedido_id is not null) as movimientos_de_pedidos;
```

**2. `stock_reservado` cuadrado.** Ninguna variante con existencias apartadas que no sostenga un pedido. Esperado: `0`.

```sql
select count(*) as variantes_sin_cuadrar from public._descuadre_reservas();
```

**3. Ningún candado colgado.** Los cinco `trg_impedir_borrado_*` puestos, y ninguna otra conexión con un candado fuerte sobre esas tablas. Esperado: `5|5|0`.

```sql
select (select count(*) from pg_trigger
         where not tgisinternal and tgname like 'trg\_impedir\_borrado\_%' and tgenabled = 'O') as candados_puestos,
       (select count(*) from pg_trigger
         where not tgisinternal and tgname like 'trg\_impedir\_borrado\_%') as candados,
       (select count(*) from pg_locks l
         where l.relation in ('public.pedidos'::regclass, 'public.pagos'::regclass, 'public.comprobantes'::regclass,
                              'public.compensaciones'::regclass, 'public.devoluciones'::regclass)
           and l.mode in ('ShareRowExclusiveLock', 'ExclusiveLock', 'AccessExclusiveLock')
           and l.pid <> pg_backend_pid()) as tablas_con_candado;
```

**4. Lo que queda para la Etapa B.** Informativa: los archivos de los pedidos borrados que siguen en el almacenamiento y las cuentas que quedaron con puntos en negativo.

```sql
select (select count(*) from storage.objects where bucket_id = 'comprobantes') as archivos_comprobantes,
       (select count(*) from storage.objects where bucket_id = 'reembolsos') as archivos_reembolsos,
       (select count(*) from storage.objects where bucket_id = 'devoluciones') as archivos_devoluciones,
       (select count(*) from public.cuenta_puntos where puntos < 0) as cuentas_con_puntos_negativos;
```

---

## §0045 · Acceso y seguridad

Archivos: `saskesita/supabase/migrations/0045_acceso_y_seguridad.sql` y su reversa, `saskesita/supabase/reversa/reversa-0045.sql`.

### Qué hace

**§1 · Cada rol del personal lee y escribe solo lo suyo.** Hasta la 0044, las políticas `*_admin_all` (0005, 0024 y 0038) y las de las fotos del catálogo (0009) usaban `es_admin()`, que acepta a cualquier integrante activo del personal. Con su sesión, la auxiliar y el almacén podían crear cupones, subir puntos, cambiar precios y existencias y leer los datos de todas las clientas. El almacén también leía pagos y comprobantes. Desde la 0045:

| Datos | Administradora | Auxiliar | Almacén |
|---|---|---|---|
| Catálogo: categorías, productos, variantes, inventario, fabricantes y series | lee y escribe | lee | lee |
| Cupones, promociones, reglas de descuento y membresías | lee y escribe | — | — |
| Boletín (`suscriptores`) | lee y borra | — | — |
| Clientas, direcciones, puntos y saldo a favor | lee | — | — |
| Pedidos, pagos, renglones, comprobantes y auditoría de pedidos | lee y cambia pedidos | lee y cambia pedidos | — |
| Eventos de Mercado Pago | lee | — | — |
| Fotos del catálogo (Storage `productos`) | sube, cambia y borra | — | — |

- Nadie del personal escribe directo en el dinero ni en los datos personales de las clientas: eso va por las funciones de la base, que revisan el rol.
- Existencias: la auxiliar y el almacén no las escriben directo; las ajustan con `ajustar_inventario` (pantalla Inventario), que revisa que sean del personal. La administradora además las escribe directo, como el resto del catálogo (por ejemplo, al crear un producto).
- «Cambia pedidos» es la política nueva `pedidos_update_personal` (UPDATE). La 0037 (`_pedidos_escritura_directa`) la limita a mover el estado según la matriz, la paquetería y la guía. No hay INSERT ni DELETE.
- Boletín: el alta va solo por la función `suscribir_boletin`. `anon` pierde todo permiso sobre la tabla y `authenticated` pierde INSERT y UPDATE.
- Cada integrante del personal sigue viendo su propia ficha y sus propias direcciones, como cualquier clienta.

**§2 · `soy_personal()`.** Dice si la sesión es de alguien del personal activo, sin mirar el nivel de la verificación en dos pasos. Decide a dónde va alguien al entrar (/panel o /cuenta), también con el código pendiente. No da permisos: las políticas siguen con `es_admin()` y `es_personal()`, que piden el código en cuanto hay un factor. Solo la ejecutan `authenticated` y `service_role`.

**§3 · «Mis direcciones».** El trigger `trg_pedidos_guardar_direccion` (AFTER INSERT en `pedidos`) guarda el domicilio de cada compra con cuenta:

- no guarda puntos de entrega;
- no duplica: compara la calle sin mayúsculas ni espacios de sobra, y el código postal;
- guarda hasta 10, y la primera queda como principal;
- si falta un dato no guarda nada, y la compra entra igual;
- no rellena pedidos viejos.

Nadie puede llamar desde fuera a su función, `_pedidos_guardar_direccion()`. La clienta borra una dirección con «Quitar» en Mis datos.

No redefine ninguna función existente.

**Con el código viejo todavía desplegado** no se rompe nada, porque hoy solo existe la administradora.

**Si el código llegara antes que el SQL,** `soy_personal()` no existiría y la tienda web lo aguanta: el personal cae en /cuenta al entrar (puede abrir /panel a mano) y `ENFORCE_2FA` no actúa. Por eso el SQL va primero.

**Lo que cambia en la tienda web con el código de este bloque:**

- Seguridad (`/panel/seguridad/2fa`) abre para los 3 roles.
- `/verificar-2fa` regresa solo a rutas internas y tiene botón para salir.
- Los mensajes de entrar, registrarse y cambiar la contraseña dicen qué pasó, y el formulario ya no borra lo escrito.
- `/login?error=auth` explica que el enlace venció.
- «Cerrar sesión» cierra solo ese aparato, y cambiar la contraseña cierra todos.
- Mi cuenta muestra solo lo propio, también al personal.
- Mis direcciones tiene «Quitar».

### Previas (solo lectura)

**a) Lo que la 0045 necesita.** Esperado: `true | true | true | true | true`.

```sql
select to_regprocedure('public.es_personal(public.rol_admin[])') is not null as es_personal,
       to_regclass('public.fabricantes') is not null as fabricantes,
       to_regprocedure('public.tareas_hoy()') is not null as tareas_hoy,
       to_regprocedure('public.preventa_resumen(uuid[])') is not null as preventa_resumen,
       to_regprocedure('public.buscar_catalogo(jsonb)') is not null as buscar_catalogo;
```

Si alguna sale en `false`, **detente**: falta una migración de la Etapa A.

**b) Todavía no se aplicó.** Esperado: `true | true | 0044 | 20261003004736`.

```sql
select to_regprocedure('public.soy_personal()') is null as sin_soy_personal,
       not exists (select 1 from pg_trigger where tgname = 'trg_pedidos_guardar_direccion') as sin_trigger,
       (select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}$') as ultima,
       (select max(version) from supabase_migrations.schema_migrations where version !~ '^\d{4}$') as ultima_larga;
```

La regla es «max de 4 dígitos | max de las largas». `ultima` es la última migración de la reorganización (4 dígitos). `ultima_larga` es la última de las versiones largas (fecha y hora): en producción es la 0033, que quedó registrada como `20261003004736` porque se aplicó con el MCP de Supabase. Si `ultima_larga` sale con otra, alguien registró una migración fuera de la cadena: **detente** y avisa. En la pila local todas van con 4 dígitos y `ultima_larga` sale vacía; el ensayo de la cadena registra la 0033 como en producción.

Si sale `false | false | 0045 | 20261003004736`, la 0045 ya está aplicada: pasa a la verificación.

**c) El personal de hoy (informativo).** Esperado: una sola fila, la administradora, activa.

```sql
select ua.rol, ua.activo,
       (select count(*) from auth.mfa_factors f
         where f.user_id = ua.auth_user_id and f.status = 'verified') as factores
  from public.usuarios_admin ua order by ua.rol;
```

### Aplicar

Lo hace `antes-de-encender.sh`: respaldo del día, previas y `psql --single-transaction -v ON_ERROR_STOP=1` sobre la copia fijada de la 0045. Registra la versión `0045` en `supabase_migrations.schema_migrations` y termina con la verificación. La migración es re-ejecutable: si se corre dos veces, el resultado es el mismo.

### Verificación (solo lectura)

**1. Políticas.** Compara **todas** las políticas de las 22 tablas que tocó la 0045, y las de Storage que nombran el depósito `productos` (las fotos del catálogo), con la lista esperada, sin importar cómo se llamen. Esperado: **ninguna fila**. Cada fila dice qué política falta, sobra o tiene otro comando. Una que sobra puede ser una creada a mano en el panel de Supabase: revísala antes de seguir. La lista vale justo después de la 0045; si una migración posterior de la cadena agrega políticas a estas tablas, su sección lo dice.

```sql
with esperadas(tabla, politica, cmd) as (values
  ('categorias', 'categorias_admin_all', 'SELECT'),
  ('categorias', 'categorias_escribe_administradora', 'ALL'),
  ('categorias', 'categorias_select_publico', 'SELECT'),
  ('productos', 'productos_admin_all', 'SELECT'),
  ('productos', 'productos_escribe_administradora', 'ALL'),
  ('productos', 'productos_select_activos', 'SELECT'),
  ('variantes', 'variantes_admin_all', 'SELECT'),
  ('variantes', 'variantes_escribe_administradora', 'ALL'),
  ('variantes', 'variantes_select_de_productos_activos', 'SELECT'),
  ('inventario', 'inventario_admin_all', 'SELECT'),
  ('inventario', 'inventario_escribe_administradora', 'ALL'),
  ('inventario', 'inventario_select_de_productos_activos', 'SELECT'),
  ('fabricantes', 'fabricantes_admin_all', 'SELECT'),
  ('fabricantes', 'fabricantes_escribe_administradora', 'ALL'),
  ('fabricantes', 'fabricantes_select_publico', 'SELECT'),
  ('franquicias', 'franquicias_admin_all', 'SELECT'),
  ('franquicias', 'franquicias_escribe_administradora', 'ALL'),
  ('franquicias', 'franquicias_select_publico', 'SELECT'),
  ('cupones', 'cupones_admin_all', 'ALL'),
  ('promociones', 'promociones_admin_all', 'ALL'),
  ('reglas_descuento', 'reglas_descuento_admin_all', 'ALL'),
  ('membresias', 'membresias_admin_all', 'ALL'),
  ('suscriptores', 'suscriptores_lee_administradora', 'SELECT'),
  ('suscriptores', 'suscriptores_borra_administradora', 'DELETE'),
  ('clientes', 'clientes_admin_all', 'SELECT'),
  ('clientes', 'clientes_select_propio', 'SELECT'),
  ('clientes', 'clientes_insert_propio', 'INSERT'),
  ('clientes', 'clientes_update_propio', 'UPDATE'),
  ('direcciones', 'direcciones_admin_all', 'SELECT'),
  ('direcciones', 'direcciones_select_propias', 'SELECT'),
  ('direcciones', 'direcciones_insert_propias', 'INSERT'),
  ('direcciones', 'direcciones_update_propias', 'UPDATE'),
  ('direcciones', 'direcciones_delete_propias', 'DELETE'),
  ('cuenta_puntos', 'cuenta_puntos_admin_all', 'SELECT'),
  ('cuenta_puntos', 'cuenta_puntos_select_propia', 'SELECT'),
  ('movimientos_puntos', 'movimientos_puntos_admin_all', 'SELECT'),
  ('movimientos_puntos', 'movimientos_puntos_select_propios', 'SELECT'),
  ('saldos_a_favor', 'saldos_a_favor_admin_all', 'SELECT'),
  ('saldos_a_favor', 'saldos_select_propios', 'SELECT'),
  ('pedidos', 'pedidos_admin_all', 'SELECT'),
  ('pedidos', 'pedidos_update_personal', 'UPDATE'),
  ('pedidos', 'pedidos_select_propios', 'SELECT'),
  ('pagos', 'pagos_admin_all', 'SELECT'),
  ('pagos', 'pagos_select_propios', 'SELECT'),
  ('pedido_items', 'pedido_items_admin_all', 'SELECT'),
  ('pedido_items', 'pedido_items_select_propios', 'SELECT'),
  ('comprobantes', 'comprobantes_admin_all', 'SELECT'),
  ('comprobantes', 'comprobantes_select_propios', 'SELECT'),
  ('comprobantes', 'comprobantes_insert_propios', 'INSERT'),
  ('auditoria_pedidos', 'auditoria_pedidos_select_admin', 'SELECT'),
  ('mp_eventos_webhook', 'mp_eventos_webhook_select_admin', 'SELECT'),
  ('objects', 'productos_img_admin_insert', 'INSERT'),
  ('objects', 'productos_img_admin_update', 'UPDATE'),
  ('objects', 'productos_img_admin_delete', 'DELETE')
), reales as (
  select tablename::text as tabla, policyname::text as politica, cmd::text as cmd
    from pg_policies
   where (schemaname = 'public'
          and tablename in (select e.tabla from esperadas e where e.tabla <> 'objects'))
      or (schemaname = 'storage' and tablename = 'objects'
          and coalesce(qual, '') || ' ' || coalesce(with_check, '') ~ '''productos''')
)
select coalesce(e.tabla, r.tabla) as tabla, coalesce(e.politica, r.politica) as politica,
       case when r.politica is null then 'falta'
            when e.politica is null then 'sobra'
            else 'es ' || r.cmd || ', se esperaba ' || e.cmd end as problema
  from esperadas e
  full join reales r on r.tabla = e.tabla and r.politica = e.politica
 where e.politica is null or r.politica is null or e.cmd <> r.cmd
 order by 1, 2;
```

**1b. Invariante: nadie del personal escribe con `es_admin()`.** Es el invariante de seguridad de la 0045. `es_admin()` acepta a cualquier integrante activo del personal, así que ninguna política de escritura (todo lo que no es SELECT) de `public` ni de Storage debe usarla. Revisa las condiciones, no los nombres: ve también una política creada a mano con cualquier nombre. Esperado: **ninguna fila**.

```sql
select schemaname, tablename, policyname, cmd
  from pg_policies
 where schemaname in ('public', 'storage') and cmd <> 'SELECT'
   and (coalesce(qual, '') ~ 'es_admin\(\)' or coalesce(with_check, '') ~ 'es_admin\(\)')
 order by 1, 2, 3;
```

**2. Funciones nuevas y sus permisos.** Esperado: `true | false | true | false`.

```sql
select to_regprocedure('public.soy_personal()') is not null as existe,
       has_function_privilege('anon', 'public.soy_personal()', 'execute') as anon,
       has_function_privilege('authenticated', 'public.soy_personal()', 'execute') as authenticated,
       has_function_privilege('authenticated', 'public._pedidos_guardar_direccion()', 'execute') as trigger_desde_fuera;
```

**3. El trigger.** Esperado: una fila, `trg_pedidos_guardar_direccion | O`.

```sql
select tgname, tgenabled from pg_trigger
 where tgrelid = 'public.pedidos'::regclass and tgname = 'trg_pedidos_guardar_direccion';
```

**4. Permisos del boletín.** Esperado: `false | false | false | false`.

```sql
select has_table_privilege('anon', 'public.suscriptores', 'select') as anon_lee,
       has_table_privilege('anon', 'public.suscriptores', 'insert') as anon_crea,
       has_table_privilege('authenticated', 'public.suscriptores', 'insert') as clienta_crea,
       has_table_privilege('authenticated', 'public.suscriptores', 'update') as clienta_cambia;
```

**5. Nada se encendió.** `select public.version_esquema();` da `36`.

**6. Invariantes del dinero (pedido confiable).** No es el invariante de la 0045 (ese es el 1b): revisa que pedidos, pagos y existencias apartadas cuadren (I1 a I9, runbook 0036). Va aquí porque la 0045 agrega un trigger a `pedidos`. Corre la copia fijada `.superpowers/prod/0045/verificar/16-invariantes.sql`: `saskesita/supabase/snippets/invariantes_pedido_confiable.sql` como está en `main` (la I3 cambia con la 0047). Esperado: **vacío**.

En la pila local, sin la limpieza, salen 2 filas I4 que vienen de antes de la 0045 y que la 0045 no cambia: las variantes `c1000000-0000-0000-0000-000000000002` y `c1000000-0000-0000-0000-000000000008`, con «reservado 0, esperado 1». Son de los pedidos de ejemplo #1002 y #1005 de `0003_seed.sql`. En producción no se dan por hechas: las invariantes de la 0037 salieron vacías en producción el 2026-12-12. De todos modos, la revisión previa de `antes-de-encender.sh` ofrece borrar los pedidos de demostración y de prueba (ver «Limpieza de los pedidos de prueba») y después corre esta lectura antes del primer respaldo: si sale algo, se detiene sin aplicar nada.

**7. Huella por función.** El md5 del cuerpo de las dos funciones nuevas, el mismo que da el archivo de la 0045, y sus atributos: `definer` o `invoker` (security definer), la volatilidad, el `search_path`, el lenguaje, `strict`, lo que devuelve y los argumentos (con sus valores por omisión). Se compara función por función, como en las demás secciones. Esperado: **ninguna fila**. Cada fila dice qué función falta, tiene otro cuerpo (`otra definición`) o el mismo cuerpo con otros atributos (`otros atributos: …`, con los que tiene).

```sql
with esperadas(firma, md5, atributos) as (values
  ('public._pedidos_guardar_direccion()', 'b8702a06b78e00efd32c55066e33106a', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=trigger argumentos='),
  ('public.soy_personal()', 'a848a29f3aa3944f1c8a7d0094b0c728', 'definer stable search_path="" lenguaje=sql strict=false devuelve=boolean argumentos=')
), reales as (
  select e.*, p.oid, md5(p.prosrc) as md5_real,
         concat_ws(' ', case when p.prosecdef then 'definer' else 'invoker' end,
                   case p.provolatile when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                   array_to_string(p.proconfig, ' '),
                   'lenguaje=' || (select l.lanname from pg_language l where l.oid = p.prolang),
                   'strict=' || p.proisstrict::text,
                   'devuelve=' || pg_get_function_result(p.oid),
                   'argumentos=' || pg_get_function_arguments(p.oid)) as atributos_reales
    from esperadas e
    left join pg_proc p on p.oid = to_regprocedure(e.firma)
)
select firma, case when oid is null then 'falta'
                   when md5_real <> md5 then 'otra definición'
                   else 'otros atributos: ' || atributos_reales end as problema
  from reales
 where oid is null or md5_real <> md5 or atributos_reales <> atributos
 order by 1;
```

### Después del SQL: Supabase y Vercel (lo hace el usuario)

Claude pasa en el chat las direcciones exactas de cada pantalla.

1. **Supabase → Authentication → Multi-Factor:** confirmar que TOTP (la aplicación de autenticación) está habilitado.
2. **Supabase → Authentication → Emails → Templates.** Así el enlace del correo sirve aunque se abra en otro aparato. El callback ya acepta `token_hash`, así que este paso puede ir antes o después del despliegue.
   - «Confirm signup»: pegar `saskesita/supabase/templates/confirmacion.html`, con el asunto «Confirma tu cuenta en Saskesita».
   - «Reset password»: pegar `saskesita/supabase/templates/recuperacion.html`, con el asunto «Cambia tu contraseña de Saskesita».
3. **Supabase → Authentication → URL Configuration:**
   - Site URL: `https://saskesitashop.com.mx`.
   - Redirect URLs debe incluir `https://saskesitashop.com.mx/auth/callback`.
4. **Fusionar el PR** (lo hace el usuario, después de verificar la 0050) y esperar a que Vercel publique.
5. **La dueña activa su verificación en dos pasos** en `https://saskesitashop.com.mx/panel/seguridad/2fa`. Después cierra sesión y vuelve a entrar: le debe pedir el código.
6. **Vercel → Settings → Environment Variables:** `ENFORCE_2FA` = `1`, solo en Production, y volver a desplegar. Desde ahí, el personal sin factor es llevado a Seguridad antes de usar el panel. Para los 3 roles se probó que no queda en un bucle.

### Si la dueña pierde su teléfono

No hay pantalla para esto (decisión 4 del bloque). Se hace a mano en Supabase, con una de estas dos opciones:

- **En la pantalla de Supabase:** Authentication → Users → la usuaria → quitar su factor de verificación en dos pasos («Remove MFA factor»; el nombre exacto del botón puede cambiar).
- **En el SQL Editor** (esto sí escribe). Cambia `<correo>` por el de la dueña; da igual si lo escribes con mayúsculas.

  1. Confirma que es su cuenta. Esperado: una fila, con su correo.

     ```sql
     select id, email from auth.users where lower(email) = lower('<correo>');
     ```
  2. Cierra todas sus sesiones (también la que haya quedado abierta en el teléfono perdido) y quita su factor. Sus datos no se tocan. Esperado: una fila, `sesiones_cerradas | factores_quitados`, con `factores_quitados` en 1 o más. Las sesiones pueden ser 0 si no tenía ninguna abierta. Si `factores_quitados` sale en 0, ya no tenía factor o el correo no es el del paso 1.

     ```sql
     with cuenta as (select id from auth.users where lower(email) = lower('<correo>')),
          sesiones as (delete from auth.sessions where user_id in (select id from cuenta) returning 1),
          factores as (delete from auth.mfa_factors where user_id in (select id from cuenta) returning 1)
     select (select count(*) from sesiones) as sesiones_cerradas,
            (select count(*) from factores) as factores_quitados;
     ```

Después entra con su contraseña en el teléfono nuevo. Con `ENFORCE_2FA=1`, el panel la lleva a Seguridad para activar el factor otra vez. Si cree que alguien más vio su contraseña, la cambia en «¿Olvidaste tu contraseña?».

### Alta y baja de personal

No hay pantalla para esto (decisión 5 del bloque). Se hace con SQL en el SQL Editor (estas consultas sí escriben). Ya se probó que nadie del personal puede subirse de rol ni darse de alta solo, y que una baja surte efecto en la siguiente página que abra.

**Alta:**

1. La persona se crea su cuenta en `https://saskesitashop.com.mx/registro` con su correo y confirma el correo.
2. Se le da su rol: `'auxiliar'` o `'almacen'`, porque `'administradora'` es solo para la dueña. El correo se compara sin mayúsculas. Esperado: una fila con su nombre, su correo, el rol y `activo` en `true`. Si no sale ninguna fila (en psql, `INSERT 0 0`), no hay una cuenta con ese correo: revisa que ya se haya registrado y que el correo esté bien escrito. Si sale «duplicate key», ya es del personal: usa el cambio de rol de abajo.

   ```sql
   insert into public.usuarios_admin (auth_user_id, nombre, email, rol, activo)
   select id, '<Nombre>', email, 'auxiliar', true from auth.users where lower(email) = lower('<correo>')
   returning nombre, email, rol, activo;
   ```
3. Cierra sesión y vuelve a entrar: cae en el panel con su menú. Con `ENFORCE_2FA=1`, primero la lleva a Seguridad para activar su verificación en dos pasos.

**Baja.** Esperado: una fila con su correo, su rol y `activo` en `false`. Si no sale ninguna fila (en psql, `UPDATE 0`), ese correo no es del personal o está mal escrito.

```sql
update public.usuarios_admin set activo = false
 where auth_user_id = (select id from auth.users where lower(email) = lower('<correo>'))
returning email, rol, activo;
```

Para reactivarla se usa la misma consulta con `activo = true`. Para cambiarle el rol se usa `set rol = 'almacen'` (o `'auxiliar'`). Su cuenta de clienta sigue existiendo: con la baja solo deja de ser del personal.

### Reversa

**Orden:** primero se revierte el código, si ya se fusionó, y después la base. Si solo se revierte la base con el código nuevo publicado, `soy_personal()` deja de existir y el personal cae en /cuenta al entrar.

- La corre el script de la cadena (`antes-de-encender.sh`, modo reversa), de la 0050 a la 0045. La 0045 va al final: cada reversa exige que la siguiente migración ya esté revertida.
- `reversa-0045.sql` regresa las políticas y los permisos de antes:
  - las `*_admin_all` vuelven a `es_admin()`, con FOR ALL o solo lectura según estaban;
  - vuelve `suscriptores_admin_all` con sus permisos para `anon` y `authenticated`;
  - las de las fotos vuelven a como las dejó la 0009.
- Borra `soy_personal()`, el trigger y su función. Las direcciones que ya se guardaron se quedan, porque son datos de la clienta.
- Es re-ejecutable.

**Verificación tras la reversa.** Esperado: `true | true | true`.

```sql
select to_regprocedure('public.soy_personal()') is null as sin_soy_personal,
       not exists (select 1 from pg_trigger where tgname = 'trg_pedidos_guardar_direccion') as sin_trigger,
       exists (select 1 from pg_policies
                where tablename = 'suscriptores' and policyname = 'suscriptores_admin_all') as boletin_como_antes;
```

### Ensayo en local

Pila local desde cero con `supabase db reset` (0001 a 0045):

- La 0045 se aplicó dos veces seguidas, después la reversa y después otras dos veces. `tests/integracion/reversa-0045.test.ts` prueba que la reversa regresa las políticas de antes y que la 0045 las deja igual otra vez.
- `tests/integracion/runbook-0045.test.ts` corre en esa pila las consultas 1 a 4 de la verificación tal como están escritas aquí. Dan lo esperado, y la 1 y la 1b ven una política de más con cualquier nombre (la prueba la crea en una transacción que se deshace).
- Las previas a y b (con la 0045 ya aplicada, la b da `false | false | 0045`) y la verificación 5 se corrieron a mano y dieron lo esperado. La c, que es informativa, da las 4 cuentas de prueba del personal. La 6 da las 2 filas I4 de los pedidos de ejemplo descritas arriba.
- Las consultas del teléfono perdido, el alta y la baja se corrieron en esa pila con una cuenta de prueba, dentro de una transacción que se deshizo, y dieron lo esperado.
- La regresión completa del cierre del bloque (unit, contract, integración, RLS, todos los proyectos de Playwright, la tienda encendida, la compilación y el presupuesto de rendimiento) quedó en verde. Las cifras están en el PR.

---

## §0046 · Checkout, precios y saldo

Archivos: `saskesita/supabase/migrations/0046_checkout_precios_saldo.sql` y su reversa, `saskesita/supabase/reversa/reversa-0046.sql`.

### Qué hace

**Precio (A/H1).** `crear_pedido` compara al centavo, sin tolerancia, el precio, el anticipo mínimo de preventa y los totales que vio la clienta contra los de la base. Si algo cambió, no crea el pedido y responde `PRECIO_CAMBIO` con la lista de productos que cambiaron (T&C 3.2: el precio que aceptas «no cambia»). La fecha estimada y el empaque no se comparan: la fecha es estimada y no es precio.

**WhatsApp con contra entrega (A/H5).** Con la tienda encendida, un pedido con pago contra entrega exige un WhatsApp de México de 10 dígitos (acepta `+52` o `521` al frente) y, si falta, responde `TELEFONO_REQUERIDO`. Con la tienda apagada no se exige.

**País de origen (A/H13).** El trigger nuevo `trg_productos_pais_activo` no deja guardar un producto activo sin país de origen, ni al crearlo, ni al publicarlo, ni al borrarle el país: responde `PAIS_ORIGEN_REQUERIDO` (T&C 3.5). Solo actúa con la tienda encendida; pasar un producto a inactivo o a borrador nunca se traba. El encendido (`saskesita/supabase/snippets/0036_activar.sql`) ahora se detiene con la compuerta `productos_sin_pais` si queda algún producto activo sin país.

**Saldo a favor (D/H03).** La tabla nueva `saldo_consumos` anota qué saldo usó cada pedido y con qué caducidad. Cuando el pedido se cancela, vence o se compensa con crédito, el saldo vuelve con su condición:

- el que no caducaba sigue sin caducar;
- el que tenía fecha la conserva, con un piso de hoy + 30 días para no devolverlo vencido;
- si vuelve solo una parte, primero lo más favorable para la clienta: lo que no caduca y luego la fecha más lejana;
- un pedido de antes de la 0046, que no tiene consumos anotados, repone como hasta hoy: a un año.

Cada tramo vuelve en una fila nueva de saldo. La tabla tiene RLS sin políticas: solo la escriben y leen las funciones de la base, y el servidor (`service_role`) solo la lee. La tienda web no la consulta.

**Cupón (inv F5/8 y F11/4).** El uso del cupón ya volvía al cancelar o vencer el pedido. Ahora vuelve una sola vez: si el crédito del pedido ya se devolvió, una cancelación posterior no regresa otra vez el uso ni el saldo.

**Saldo vencido y limpieza (FX-02 y E/P-12).** `mantenimiento_diario` es lo que corre el cron diario de las 04:30, hora del Centro (`mantenimiento-saskesita`, `30 10 * * *` en UTC). Ese cron ya corre en producción desde la 0036, con la tienda apagada, y la función no revisa si la tienda está encendida. Por eso, desde su primera corrida después de aplicar la 0046 (las 04:30 siguientes), aunque la tienda siga apagada, además:

- pasa a `'expirado'` el saldo disponible cuya fecha ya pasó (vale hasta el final del día de `expira_en`);
- borra los «Avísame» ya avisados hace más de 90 días o pendientes desde hace más de 12 meses;
- borra las ventanas de `rate_limits` de más de un día.

**Funciones.** Redefine, cada una copiada completa desde su definición vigente: `crear_pedido` (0040), `reponer_credito_pedido` (0034), `_caida_total`, `_cancelar_pedido_interno`, `_emitir_credito`, `_aplicar_eleccion` y `mantenimiento_diario` (0036). Crea tres internas: `_reponer_saldo_usado`, `_asignar_saldo_usado` y `_productos_pais_activo` (la del trigger). Ninguna recibe permisos nuevos; `crear_pedido` conserva los suyos (los quita el encendido) y `version_esquema()` sigue en 36.

**Los dos órdenes funcionan.** El código viejo con el SQL nuevo funciona: el precio, el anticipo y los totales que manda la tienda son opcionales para `crear_pedido`, y el teléfono y el país solo se exigen con la tienda encendida. El código nuevo con el SQL viejo también: la base ignora los datos de más y nunca responde `PRECIO_CAMBIO`. Aun así, el SQL va primero.

**Lo que cambia en la tienda web con el código de este bloque:**

- `/carrito` y `/checkout` ponen el carrito al día al abrirse: precio, anticipo, fecha, piezas que quedan y productos que ya no se venden, con un aviso de cada cambio. Si aun así cambia algo al confirmar, sale el mensaje de `PRECIO_CAMBIO` y el resumen se actualiza.
- El carrito no deja juntar más de 20 piezas ni más de las que hay.
- Con contra entrega, el WhatsApp es obligatorio. Las formas de pago y el resumen antes de confirmar usan los textos de §4.1 y §4.2 de los textos del checkout (`docs/legal/2026-12-16-textos-legales-para-abogado.md`).
- El checkout ya no ofrece el saldo vencido.
- En el panel, un producto publicado no se guarda sin país de origen.
- El ticket de «Mi pedido» enlaza la versión de los términos que la clienta aceptó.
- La ficha de una preventa ya no promete pago contra entrega.
- Favoritos se pone al día con el precio y el estado del catálogo, y quita lo que ya no se vende.
- Comprar, cancelar y editar productos ponen al día el catálogo al instante (antes tardaba hasta 60 segundos).
- El héroe de la portada solo muestra un producto que se puede comprar y tiene foto.

### Previas (solo lectura)

**a) Lo que la 0046 necesita.** Esperado: **ninguna fila**. Cada fila dice qué falta; si sale alguna, **detente**: falta una migración anterior.

```sql
select falta from (
  select f as falta from unnest(array[
    'public.crear_pedido(jsonb)', 'public._apartar_preventas(jsonb,text,text)',
    'public.reponer_credito_pedido(uuid)', 'public._caida_total(uuid,text,text)',
    'public._cancelar_pedido_interno(uuid,text,text)', 'public._emitir_credito(uuid)',
    'public._aplicar_eleccion(uuid,text,text,text,text,text,timestamp with time zone)',
    'public.mantenimiento_diario()', 'public._config(text)', 'public.soy_personal()'
  ]) as f where to_regprocedure(f) is null
  union all
  select t from unnest(array['public.avisame', 'public.rate_limits']) as t where to_regclass(t) is null
  union all
  select 'public.productos.pais_origen' where not exists (
    select 1 from pg_attribute
     where attrelid = 'public.productos'::regclass and attname = 'pais_origen' and not attisdropped)
) x order by 1;
```

**b) Todavía no se aplicó.** Esperado: `true | true | false | 0045 | 20261003004736`.

```sql
select to_regclass('public.saldo_consumos') is null as sin_saldo_consumos,
       not exists (select 1 from pg_trigger where tgname = 'trg_productos_pais_activo') as sin_trigger,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida,
       (select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}$') as ultima,
       (select max(version) from supabase_migrations.schema_migrations where version !~ '^\d{4}$') as ultima_larga;
```

Regla «max de 4 dígitos | max de las largas», como en la previa b de la §0045: si `ultima_larga` no es `20261003004736`, **detente** y avisa.

- Si sale `false | false | false | 0046 | 20261003004736`, la 0046 ya está aplicada: pasa a la verificación.
- Si `tienda_encendida` sale en `true`, **detente**: la cadena se aplica con la tienda apagada (Etapa A).

**c) Informativos.** No detienen nada. `activos_sin_pais` son los productos que la dueña debe completar antes de encender (Panel → Productos; «Hoy» también los lista). `saldos_por_expirar` es el saldo vencido que la primera corrida del mantenimiento después de aplicar la 0046 pasará a `'expirado'`, aunque la tienda siga apagada.

```sql
select (select count(*) from public.productos
         where estado = 'activo' and coalesce(btrim(pais_origen), '') = '') as activos_sin_pais,
       (select count(*) from public.saldos_a_favor
         where estado = 'disponible'
           and expira_en < (now() at time zone 'America/Mexico_City')::date) as saldos_por_expirar;
```

**d) Las funciones que la 0046 redefine, como las dejó la cadena.** El md5 **normalizado** (sin espacios, tabuladores ni saltos de línea) del cuerpo de cada una es el de su definición de antes (0034, 0036 y 0040). Normalizado, para que no estorbe la deriva de formato que tienen algunas funciones en producción. Esperado: **ninguna fila**. Si sale alguna con `otra definición`, alguien cambió esa función en producción: **detente** y avisa. Con la 0046 ya aplicada salen las 7.

```sql
with esperadas(firma, md5) as (values
  ('public._aplicar_eleccion(uuid,text,text,text,text,text,timestamp with time zone)', '00b3e7617438b4fb83b7370505be222e'),
  ('public._caida_total(uuid,text,text)', '2b4f052fd9eedb29424d341e2fec45eb'),
  ('public._cancelar_pedido_interno(uuid,text,text)', '39895618c6acba941a0b34810f8f3869'),
  ('public._emitir_credito(uuid)', '85a9eb6fa2da271eb3def78ba233bd02'),
  ('public.crear_pedido(jsonb)', 'b137c272570023fb0632c4b96aa84ddb'),
  ('public.mantenimiento_diario()', '6edecc856a564d66d0b4bc66a30e1e2f'),
  ('public.reponer_credito_pedido(uuid)', '4fb46a90eabf8f8a4fd295dec2fea6ab')
)
select e.firma, case when p.oid is null then 'falta' else 'otra definición' end as problema
  from esperadas e
  left join pg_proc p on p.oid = to_regprocedure(e.firma)
 where p.oid is null or md5(regexp_replace(p.prosrc, '[ \t\n\r]+', '', 'g')) <> e.md5
 order by 1;
```

### Aplicar

Lo hace `antes-de-encender.sh`: respaldo del día, previas y `psql --single-transaction -v ON_ERROR_STOP=1` sobre la copia fijada de la 0046. Registra la versión `0046` en `supabase_migrations.schema_migrations` y termina con la verificación. La migración es re-ejecutable: si se corre dos veces, el resultado es el mismo. No se corre `mantenimiento_diario()` a mano: lo corre el cron.

### Verificación (solo lectura)

**1. La tabla `saldo_consumos`.** Existe, con RLS y sin políticas; ni la visitante ni la clienta la leen, y el servidor solo la lee. Esperado: `true | true | 0 | false | false | true | false`.

```sql
select to_regclass('public.saldo_consumos') is not null as existe,
       (select relrowsecurity from pg_class where oid = 'public.saldo_consumos'::regclass) as rls,
       (select count(*) from pg_policies
         where schemaname = 'public' and tablename = 'saldo_consumos') as politicas,
       has_table_privilege('anon', 'public.saldo_consumos', 'select') as anon_lee,
       has_table_privilege('authenticated', 'public.saldo_consumos', 'select') as clienta_lee,
       has_table_privilege('service_role', 'public.saldo_consumos', 'select') as servidor_lee,
       has_table_privilege('service_role', 'public.saldo_consumos', 'insert, update, delete') as servidor_escribe;
```

**2. El trigger del país.** Esperado: una fila, `trg_productos_pais_activo | O`.

```sql
select tgname, tgenabled from pg_trigger
 where tgrelid = 'public.productos'::regclass and tgname = 'trg_productos_pais_activo';
```

**3. Permisos de las funciones.** Las nuevas y las redefinidas, salvo `crear_pedido` (la 4). Nadie de fuera las ejecuta; el servidor solo ejecuta `reponer_credito_pedido`, como desde la 0034. Esperado: **ninguna fila**. Cada fila dice qué permiso sobra o falta.

```sql
with esperadas(firma, servidor) as (values
  ('public._reponer_saldo_usado(uuid,uuid,numeric)', false),
  ('public._asignar_saldo_usado(uuid,numeric)', false),
  ('public._productos_pais_activo()', false),
  ('public._caida_total(uuid,text,text)', false),
  ('public._cancelar_pedido_interno(uuid,text,text)', false),
  ('public._emitir_credito(uuid)', false),
  ('public._aplicar_eleccion(uuid,text,text,text,text,text,timestamp with time zone)', false),
  ('public.mantenimiento_diario()', false),
  ('public.reponer_credito_pedido(uuid)', true)
)
select e.firma, x.problema
  from esperadas e
  cross join lateral (select to_regprocedure(e.firma) as oid) p
  cross join lateral (values
    (case when p.oid is null then 'falta' end),
    (case when has_function_privilege('anon', p.oid, 'execute') then 'anon la ejecuta' end),
    (case when has_function_privilege('authenticated', p.oid, 'execute') then 'authenticated la ejecuta' end),
    (case when has_function_privilege('service_role', p.oid, 'execute') <> e.servidor
          then case when e.servidor then 'service_role ya no la ejecuta' else 'service_role la ejecuta' end end)
  ) as x(problema)
 where x.problema is not null
 order by 1, 2;
```

**4. Permisos de `crear_pedido`.** Quedan igual que antes de la 0046. Con la tienda apagada, esperado: `true | true | true`. Después de encender, el activar les quita el permiso a `anon` y `authenticated`: `false | false | true`.

```sql
select has_function_privilege('anon', 'public.crear_pedido(jsonb)', 'execute') as anon,
       has_function_privilege('authenticated', 'public.crear_pedido(jsonb)', 'execute') as authenticated,
       has_function_privilege('service_role', 'public.crear_pedido(jsonb)', 'execute') as servidor;
```

**5. Huella por función.** El md5 del cuerpo de cada función, el mismo que da el archivo de la 0046, y sus atributos (como en la §0045). Se compara función por función, no con la huella de todo `public`, porque en producción el formato de otras funciones difiere. Vale justo después de la 0046: una migración posterior que redefina alguna de estas funciones lo dice en su sección. Esperado: **ninguna fila**.

```sql
with esperadas(firma, md5, atributos) as (values
  ('public.crear_pedido(jsonb)', 'c6dadb27da5dd245fe548d0900113209', 'definer volatile search_path=public lenguaje=plpgsql strict=false devuelve=jsonb argumentos=payload jsonb'),
  ('public.reponer_credito_pedido(uuid)', '42113fd3ce8f587cd6af4a141a4590bb', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=void argumentos=p_pedido_id uuid'),
  ('public._caida_total(uuid,text,text)', '813ccdf722387c45bd394e30d893b3c7', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=void argumentos=p_pedido_id uuid, p_origen text, p_motivo text'),
  ('public._cancelar_pedido_interno(uuid,text,text)', '2e60521a2f0dbbfa731dedd90b7f8708', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=void argumentos=p_pedido_id uuid, p_origen text, p_motivo text'),
  ('public._emitir_credito(uuid)', '74297c9377c2b7dcba2529af8a71baba', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=uuid argumentos=p_compensacion_id uuid'),
  ('public._aplicar_eleccion(uuid,text,text,text,text,text,timestamp with time zone)', 'ad5aee895d2acfa071afd51f14f156ca', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_comp_id uuid, p_opcion text, p_clabe text, p_titular text, p_banco text, p_elegido_por text, p_disponible_desde timestamp with time zone'),
  ('public.mantenimiento_diario()', '8ba4aedf95b9f474779bd391948f4d3c', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos='),
  ('public._reponer_saldo_usado(uuid,uuid,numeric)', '3832300b586321abd010e9abb6d94471', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=void argumentos=p_pedido_id uuid, p_cliente uuid, p_monto numeric'),
  ('public._asignar_saldo_usado(uuid,numeric)', 'b3fe5ef327fabc9870dd27ef29f04d59', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=record argumentos=p_pedido_id uuid, p_monto numeric, OUT o_sin_caducidad boolean, OUT o_expira_en date'),
  ('public._productos_pais_activo()', 'a7082cd08a320aa8f1962efc5208f8f5', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=trigger argumentos=')
), reales as (
  select e.*, p.oid, md5(p.prosrc) as md5_real,
         concat_ws(' ', case when p.prosecdef then 'definer' else 'invoker' end,
                   case p.provolatile when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                   array_to_string(p.proconfig, ' '),
                   'lenguaje=' || (select l.lanname from pg_language l where l.oid = p.prolang),
                   'strict=' || p.proisstrict::text,
                   'devuelve=' || pg_get_function_result(p.oid),
                   'argumentos=' || pg_get_function_arguments(p.oid)) as atributos_reales
    from esperadas e
    left join pg_proc p on p.oid = to_regprocedure(e.firma)
)
select firma, case when oid is null then 'falta'
                   when md5_real <> md5 then 'otra definición'
                   else 'otros atributos: ' || atributos_reales end as problema
  from reales
 where oid is null or md5_real <> md5 or atributos_reales <> atributos
 order by 1;
```

**6. Nada se encendió.** Esperado: `36`.

```sql
select public.version_esquema();
```

**7. Invariantes del dinero (pedido confiable).** Va aquí porque la 0046 cambia cómo vuelve el saldo. Corre la copia fijada `.superpowers/prod/0046/verificar/16-invariantes.sql`: el snippet como está en `main`, igual que en la §0045. Esperado: **vacío**. En la pila local, sin la limpieza, salen las mismas 2 filas I4 de los pedidos de ejemplo descritas en la §0045.

### Etapa B (al encender)

- El cambio a `saskesita/supabase/snippets/0036_activar.sql` (la compuerta `productos_sin_pais`) obliga a volver a fijar su copia en `.superpowers/prod/0036/` y su sha256; lo hace B7.
- Antes de encender, la dueña captura el país de origen de todos los productos activos (Panel → Productos; «Hoy» los lista). Si falta alguno, el encendido se detiene con `productos_sin_pais`.
- Desde que se enciende, el WhatsApp con contra entrega y el país de origen se exigen también en la base.

### Reversa

**Orden:** primero se revierte el código, si ya se fusionó, y después la base. Los dos órdenes funcionan (ver «Qué hace»).

- La corre el script de la cadena (`antes-de-encender.sh`, modo reversa), de la 0050 hacia atrás. `reversa-0046.sql` no corre si la 0047 sigue aplicada, porque la 0047 usa `saldo_consumos`.
- Regresa las 7 funciones redefinidas a su definición de antes, copiada literal de la 0040, la 0034 y la 0036, con los mismos permisos.
- Borra el trigger del país y su función, `_reponer_saldo_usado`, `_asignar_saldo_usado` y la tabla `saldo_consumos`.
- Los datos:
  - el saldo que el mantenimiento ya pasó a `'expirado'` se queda así, porque ya estaba vencido;
  - sin `saldo_consumos`, el saldo de un pedido que se cae vuelve como antes de la 0046, a un año.
- Es re-ejecutable.

**Verificación tras la reversa.** Dos consultas.

**i) Lo nuevo ya no está.** Esperado: `true | true | true | true`.

```sql
select to_regclass('public.saldo_consumos') is null as sin_saldo_consumos,
       not exists (select 1 from pg_trigger where tgname = 'trg_productos_pais_activo') as sin_trigger,
       to_regprocedure('public._reponer_saldo_usado(uuid,uuid,numeric)') is null
         and to_regprocedure('public._asignar_saldo_usado(uuid,numeric)') is null
         and to_regprocedure('public._productos_pais_activo()') is null as sin_funciones_nuevas,
       position('PRECIO_CAMBIO' in (select prosrc from pg_proc
                                     where oid = 'public.crear_pedido(jsonb)'::regprocedure)) = 0 as crear_pedido_de_antes;
```

**ii) Cada función, como antes de la 0046.** Las 7 que la reversa regresa, función por función: el md5 del cuerpo es el de su definición vigente antes de la 0046 (la 0040, la 0034 y la 0036), el mismo que da `reversa-0046.sql`. Los permisos, como en la 3: nadie de fuera las ejecuta y el servidor solo ejecuta `reponer_credito_pedido`. Los de `crear_pedido` los revisa la 4, que da lo mismo que antes de la reversa. Esperado: **ninguna fila**. Cada fila dice qué función no volvió o qué permiso sobra o falta; con la 0046 todavía aplicada, salen las 7 con `otra definición`.

```sql
with esperadas(firma, md5, servidor) as (values
  ('public.crear_pedido(jsonb)', '330ba9c90ac12099c12678ae16cdd2e0', null),
  ('public.reponer_credito_pedido(uuid)', 'f63f59fe5b220f00dc744f88b917fce8', true),
  ('public._caida_total(uuid,text,text)', '7d2e03ac33f3fd75fc19c03acb0b8c29', false),
  ('public._cancelar_pedido_interno(uuid,text,text)', '86cdb49ded3efc116fcd2e0e049269b4', false),
  ('public._emitir_credito(uuid)', '577f4e0ab8725926b7ba6765419706b7', false),
  ('public._aplicar_eleccion(uuid,text,text,text,text,text,timestamp with time zone)', '70e9d862c9678e91fe351f0e4ced2b25', false),
  ('public.mantenimiento_diario()', '421d1781d56c6a23e12f9e44a85f33b0', false)
)
select e.firma, x.problema
  from esperadas e
  left join pg_proc p on p.oid = to_regprocedure(e.firma)
  cross join lateral (values
    (case when p.oid is null then 'falta' end),
    (case when md5(p.prosrc) <> e.md5 then 'otra definición' end),
    (case when e.servidor is not null and has_function_privilege('anon', p.oid, 'execute') then 'anon la ejecuta' end),
    (case when e.servidor is not null and has_function_privilege('authenticated', p.oid, 'execute') then 'authenticated la ejecuta' end),
    (case when has_function_privilege('service_role', p.oid, 'execute') <> e.servidor
          then case when e.servidor then 'service_role ya no la ejecuta' else 'service_role la ejecuta' end end)
  ) as x(problema)
 where x.problema is not null
 order by 1, 2;
```

### Ensayo en local

Pila local desde cero con `supabase db reset` (0001 a 0046):

- La 0046 se aplicó dos veces más con `psql -v ON_ERROR_STOP=1`, después la reversa dos veces y después otras dos veces la 0046. El ACL de `crear_pedido` quedó igual.
- `tests/integracion/reversa-0046.test.ts` prueba, en una transacción que se deshace, que:
  - la reversa regresa cada una de las 7 funciones al cuerpo exacto de su definición vigente (0040, 0034 y 0036), con los mismos permisos;
  - quita lo nuevo;
  - la 0046 vuelve a dejar todo igual;
  - la reversa no corre si la 0047 está aplicada.
- `tests/integracion/runbook-0046.test.ts` corre en esa pila las previas a, b y c, la verificación 1 a 6 y la verificación tras la reversa (i y ii) tal como están escritas aquí. Dan lo esperado; la previa b da `false | false | false | 0046`, porque la 0046 ya estaba aplicada. Además, la prueba revisa que:
  - la previa a ve lo que falta;
  - la previa b da `0045` si la última registrada es la 0045, como en producción antes de aplicar;
  - la 3 y la ii ven un permiso de más o de menos;
  - la 5 ve una función con otra definición;
  - los md5 de la 5 son los del archivo de la 0046, y los de la ii, los de la definición vigente antes de la 0046;
  - el cron `mantenimiento-saskesita` está activo con la tienda apagada y pasa a `'expirado'` el saldo vencido.
- La 7 da las 2 filas I4 de los pedidos de ejemplo descritas en la §0045.
- La regresión completa del cierre del bloque quedó en verde: unit, contract, integración, RLS, todos los proyectos de Playwright, la tienda encendida, la compilación y el presupuesto de rendimiento. Las cifras están en `saskesita/tests/MATRIZ-DE-PRUEBAS.md` y en el PR.

---

## §0047 · Pagos por transferencia y comprobantes

Archivos: `saskesita/supabase/migrations/0047_pagos_comprobantes.sql` y su reversa, `saskesita/supabase/reversa/reversa-0047.sql`.

### Qué hace

Ordena lo que pasa con un pago por transferencia cuando un comprobante no se acepta, para que la tienda web haga lo que dicen los Términos y Condiciones (4.5 a 4.8) y los textos del checkout (§4.6) de `docs/legal/2026-12-16-textos-legales-para-abogado.md`.

**Sin intentos (A/H3).** Por pago, la clienta tiene 3 rechazos (los de «monto incompleto» no cuentan) y hasta 8 comprobantes. Al llegar a cualquiera de los dos topes ya no puede subir otro desde «Mi pedido». La función interna nueva `_pago_sin_subida` dice si un pago está en ese caso. Desde la 0047:

- **El panel adjunta tras los topes.** La administradora y la auxiliar adjuntan desde el panel el comprobante bueno que llegó por WhatsApp aunque la clienta ya no pueda subir; antes el panel también chocaba con `LIMITE_COMPROBANTES`. El tope de 3 comprobantes en revisión sigue para todos.
- **La marca «Me escribió a tiempo»** (columna nueva `pagos.clienta_escribio_en`). La pone la administradora o la auxiliar con la función nueva `registrar_clienta_escribio`: la hora del mensaje de la clienta (después de crear el pedido y antes del plazo) y una nota. Solo vale para el pago inicial (contado o anticipo) cuando la clienta ya no tiene intentos. No manda correo y no se quita; queda en `auditoria_pedidos`. Con la marca, el pedido ya no se cancela solo: se resuelve adjuntando el comprobante y aprobándolo o rechazándolo, o cancelando desde el panel.
- **La espera después de vencer el plazo.** Sin la marca, el proceso de cada hora (`liberar_reservas_vencidas`) espera 72 horas después del plazo antes de cancelar un pedido cuya clienta ya no puede subir. Las 72 horas cuentan desde que vence el plazo, no desde el último rechazo. Así la dueña alcanza a leer un WhatsApp que llegó de noche o en fin de semana. Las horas están en la clave nueva `plazos.sin_intentos_espera_horas` (72); la migración no pisa un valor ya puesto.
- **El aviso de cancelación dice la verdad (A/H2).** `cancelado_plazo` lleva cuántas rondas se rechazaron, si la clienta se quedó sin intentos y si subió algún comprobante (`subio`, aunque todas sus rondas hayan sido de «monto incompleto» o se hayan archivado). Así el correo ya no dice «no recibimos tu comprobante» cuando sí lo recibimos y no lo pudimos aceptar.
- **Los recordatorios (V6, D6).** La premisa de los avisos (`_premisa_aviso_pedido`) ya no deja salir el «súbelo» ni «Te dimos más tiempo» a quien ya no puede subir, salvo el aviso de plazo nuevo de preventa (`datos.plazo_nuevo`, B5). Con la marca no sale recordatorio. Cuando un rechazo deja a la clienta sin intentos, `rechazar_revision` encola el recordatorio de 24 h con el texto «escríbenos» en lugar de «súbelo».

**Rechazos (cualquier pedido, abierto o tardío).**

- Al rechazar por «monto incompleto», lo que falta (redondeado a centavos) debe ser mayor que cero y menor que el monto del pago; si no, `rechazar_revision` responde `FALTANTE_INVALIDO` y no toca la ronda. Un faltante vacío o de cero sigue respondiendo `MOTIVO_INVALIDO`, como antes.

**Pagos tardíos (A/H2, V3).** Un tardío es un comprobante que llega después de que el pedido se canceló.

- `rechazar_revision` avisa el rechazo de un tardío con su ventana de 7 días para subir otro (`tardio_hasta`), no con el plazo que ya venció. Si con ese rechazo la clienta ya no puede subir aunque le queden intentos (8 comprobantes), el aviso lleva `sin_subida` y el correo no le pide subir otro.
- «Cerrar sin aviso» (`cerrar_revision_sin_aviso`, solo la administradora) solo funciona en tardíos y solo con «Está duplicado» o «No corresponde a este pedido». Con un pedido abierto responde `SOLO_TARDIOS`. «No aparece en mi estado de cuenta» ya no es un cierre sin aviso: se rechaza, y la clienta recibe el motivo y 48 horas más (T&C 4.5).

**Fecha de la transferencia (A/H12).** `aprobar_revision` pide la fecha de la transferencia para reactivar o compensar un tardío y para «Registrar el pago y compensar» con el pedido abierto. Vale la que manda el panel o, si no manda ninguna, la que se guardó al adjuntar. Debe estar entre el día del pedido y hoy. Si falta responde `FALTA_FECHA_TRANSFERENCIA`, y si está fuera de ese rango, `FECHA_TRANSFERENCIA_INVALIDA`.

**«Esperando pago».** La vista `v_pagos_esperando` lleva al final dos columnas nuevas, `clienta_escribio_en` y `sin_subida`, para que el panel señale los pagos sin intentos. Sigue con `security_invoker`: el almacén y las clientas ven 0 filas.

**«Mi pedido» dice cuánto falta.** `mi_pedido` lleva en cada ronda previa el `faltante` de un rechazo de «monto incompleto» (null en los demás). Así «Mi pedido» dice «Recibimos $X; faltan $Y.» igual que el correo del rechazo (§4.6, «Monto incompleto»); si aún puede subir, le pide transferir solo lo que falta.

**«Mi pedido» dice por qué se canceló la preventa (B7-bis T1, 4).** `mi_pedido` lleva `preventa_vencida` mientras el pedido tenga renglones cancelados por no liquidarse (`no_liquidado`, que solo pone el vencimiento y quita la reversa de la pena): las preventas que se cayeron, la fecha límite (fin de la gracia), la regla que se aplicó, el tope de la pena y lo adelantado y el mínimo de esas preventas. «Mi pedido» muestra «Cancelamos tu preventa» con el aviso 4 de la §3.6 del texto legal, como el correo `preventa_vencida`; antes solo decía «Tu pedido está cancelado.». La regla sale del aviso del vencimiento (`vencida:`); como `mantenimiento_diario` borra los avisos a los 180 días (aviso de privacidad §5), sin él sale de lo que no se purga: `saldo_a_favor` si hay una compensación `no_liquidado` viva que emitió el sistema (`elegido_por = 'sistema'`), y si no, `retener`. Si después la dueña no aplicó la pena y devolvió lo adelantado (`dar_plazo_nuevo_preventa` sin pieza, `SIN_PENA_PREVENTA` en la bitácora del pago), la regla es `sin_pena` y la caja ya no dice que lo adelantado no se devuelve.

**B7-ter T1.** Esa misma regla (el aviso `vencida:` y, sin él, la compensación `no_liquidado` del sistema) la da ahora la función interna nueva `_regla_vencida_aplicada`, que nadie de fuera ejecuta. La leen `mi_pedido` y, en la 0049, `_revertir_pena_preventa` y `dar_plazo_nuevo_preventa`: pasados los 180 días, sin el aviso, la dueña todavía puede quitar la pena (T&C 6.9). Además, el panel adjunta el comprobante del saldo de una preventa que se canceló por no liquidarse en un mixto que sigue vivo con lo de existencia (ya enviado o en preparación); la 0049 lo registra y lo compensa.

**B7-ter T1 (revisión).** Una preventa «se cayó» cuando el vencimiento la canceló por no liquidarse (`no_liquidado`) y en el pedido, que sigue vivo con lo demás, ya no queda ninguna preventa con saldo por pagar. Así cuenta también un mixto con otra preventa ya pagada al 100 %. Lo dice la función interna nueva `_preventa_caida`, que nadie de fuera ejecuta. Con ella:

- `rechazar_revision` trata el saldo de esa preventa como el de un pedido cancelado: no mueve el plazo ni el recordatorio del pago, y el aviso lleva `preventa_caida` en lugar del plazo. El correo no pide subir otro comprobante ni lleva los datos bancarios: dice que la preventa ya se canceló y que, si sí transfirió el saldo, escriba por WhatsApp con su comprobante.
- `_comprobantes_antes_insertar` deja que el panel adjunte ese saldo con el mismo criterio.
- La función interna nueva `_limite_saldo_vencido` da la fecha límite del saldo (el fin de la gracia) desde el vencimiento original, que guarda `auditoria_pedidos`, aunque después se haya movido `vence_en`. La usan, en la 0049, la reversa de la pena y «Registrar el pago y compensar».
- `adjuntar_comprobante_panel` responde `FECHA_TRANSFERENCIA_INVALIDA` si la fecha de la transferencia es anterior al día de la compra (hora del centro de México).

**Funciones.** Redefine, cada una copiada completa desde su definición vigente en la 0036: `rechazar_revision`, `cerrar_revision_sin_aviso`, `aprobar_revision`, `_comprobantes_antes_insertar`, `liberar_reservas_vencidas`, `_premisa_aviso_pedido` (la 0039 la renombró), `mi_pedido` y `adjuntar_comprobante_panel` (B7-ter T1, revisión). Crea `_pago_sin_subida`, `_regla_vencida_aplicada`, `_preventa_caida` y `_limite_saldo_vencido` (B7-ter), que nadie de fuera ejecuta, y `registrar_clienta_escribio`, para el panel. Los permisos de las redefinidas no cambian. `version_esquema()` sigue en 36.

**Los dos órdenes.**

- Con el código nuevo y el SQL viejo, la pestaña «Esperando pago» falla, porque pide columnas que todavía no existen, y «Mi pedido» no dice por qué se canceló una preventa vencida. Por eso el SQL va primero.
- Con el SQL nuevo y el código viejo, el panel funciona igual salvo al cerrar o aprobar un comprobante:
  - «Cerrar sin aviso» con el pedido abierto responde `SOLO_TARDIOS`, y con el motivo «No aparece en mi estado de cuenta», `MOTIVO_INVALIDO`;
  - reactivar o compensar sin fecha, o con una fuera de rango, responde `FALTA_FECHA_TRANSFERENCIA` o `FECHA_TRANSFERENCIA_INVALIDA`;
  - adjuntar un comprobante con una fecha de transferencia anterior al día de la compra responde `FECHA_TRANSFERENCIA_INVALIDA`;
  - el rechazo del saldo de una preventa que se cayó en un mixto vivo sale sin plazo y la plantilla vieja no conoce `preventa_caida`.

  El código viejo no conoce los tres códigos nuevos y muestra el mensaje general. Además, los correos de pago se arman con las plantillas viejas. Con la tienda apagada y sin clientas, nada de eso le llega a nadie.

**Lo que cambia en la tienda web con el código de este bloque:**

- Correos de pago: «Te queda 1 intento» en singular. Sin intentos, el recordatorio, el rechazo y la cancelación dicen «escríbenos por WhatsApp» en lugar de «súbelo». El rechazo de un tardío usa su ventana de 7 días y no lleva los datos bancarios; sin intentos dice lo mismo que «Mi pedido»: escríbenos antes del fin de la ventana y, si se canceló por plazo, reactivamos o eliges reembolso o saldo a favor. Cuando la clienta ya no puede subir, el rechazo tampoco lleva los datos bancarios, su asunto es «Revisamos tu comprobante» y, si faltó dinero, dice «Recibimos $X; faltan $Y.» en lugar del motivo. Con contra entrega, «Te dimos otra fecha» y «Si se te pasó, escríbenos por WhatsApp antes del …» (A/H4). Los textos son los de §4.6 y T&C 5.5.
- Panel, «Comprobantes»: «Cerrar sin aviso» solo en tardíos y solo para la administradora, con «No corresponde a este pedido» y «Está duplicado». Los chips nuevos de rechazo son «No aparece en mi cuenta» y «Es de otro pedido»; ningún motivo le ordena a la clienta subir otro, porque eso lo dice la frase de alrededor según le queden intentos. La fecha de la transferencia es obligatoria al reactivar o compensar.
- Panel, «Esperando pago»: la tarjeta dice «Sin intentos» desde el 3.er rechazo y explica hasta cuándo se cancela sola. En «Configuración», la clave se llama «Espera después de vencer el plazo, cuando ya no le quedan intentos (horas)». Ofrece «Me escribió a tiempo» en el pago inicial y ya no ofrece «Extender plazo» sin intentos.
- Panel, detalle de un pedido cancelado: «Pagos» deja adjuntar el comprobante que llegó por WhatsApp, que pasa a «Pagos tardíos» (T&C 4.7 y 4.8).
- «Mi pedido»: después de cada rechazo dice lo que la clienta sí puede hacer: subir otro con los intentos que le quedan, escribir por WhatsApp si ya no tiene intentos o, en un pedido cancelado, escribir antes del fin de su ventana de 7 días. Si ya no puede subir y el último rechazo fue de «monto incompleto», dice cuánto falta, como el correo.
- El pago incompleto pide lo mismo en todos lados (B3-bis T23). «Lo que falta» es el faltante del rechazo de «monto incompleto» más reciente, aunque después haya otro rechazo por otro motivo. «Mi pedido» (aviso, «Transfiere», datos bancarios y resumen, con el renglón «Recibido, por confirmar»), el correo del rechazo, los recordatorios del pago y del saldo y el panel («Se esperan $Y (el resto; ya llegaron $X en la ronda n)» y «Faltaban $Y» en el historial) usan esa misma regla. Los correos la calculan al enviarse, leyendo los comprobantes del pago: no cambia el SQL.

### Previas (solo lectura)

**a) Lo que la 0047 necesita.** Esperado: **ninguna fila**. Cada fila dice qué falta; si sale alguna, **detente**: falta una migración anterior o una clave de `plazos`.

```sql
select falta from (
  select f as falta from unnest(array[
    'public._premisa_aviso_pedido(public.avisos)', 'public._plazo(text)', 'public._config(text)',
    'public.es_personal(public.rol_admin[])',
    'public._encolar_aviso(uuid,text,text,jsonb,text,timestamp with time zone,timestamp with time zone)',
    'public.rechazar_revision(uuid,uuid[],text,text,numeric)',
    'public.cerrar_revision_sin_aviso(uuid,text,text)',
    'public.aprobar_revision(uuid,uuid[],numeric,text,text,date)',
    'public._comprobantes_antes_insertar()', 'public.liberar_reservas_vencidas()',
    'public.reponer_credito_pedido(uuid)', 'public.mi_pedido(text,text,uuid)',
    'public.adjuntar_comprobante_panel(uuid,text,text,text,date)'
  ]) as f where to_regprocedure(f) is null
  union all
  select t from unnest(array['public.saldo_consumos', 'public.v_pagos_esperando', 'public.auditoria_pedidos']) as t
   where to_regclass(t) is null
  union all
  select 'plazos.' || k
    from unnest(array['max_rechazos', 'max_comprobantes', 'max_en_revision', 'tardio_dias',
                      'recordatorio_horas_antes']) as k
   where not coalesce(public._config('plazos') ? k, false)
  union all
  select 'version_esquema() >= 36' where public.version_esquema() < 36
) x order by 1;
```

**b) Todavía no se aplicó.** Esperado: `true | true | false | 0046 | 20261003004736`.

```sql
select not exists (select 1 from pg_attribute
                    where attrelid = 'public.pagos'::regclass and attname = 'clienta_escribio_en'
                      and not attisdropped) as sin_marca,
       to_regprocedure('public._pago_sin_subida(uuid)') is null as sin_pago_sin_subida,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida,
       (select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}$') as ultima,
       (select max(version) from supabase_migrations.schema_migrations where version !~ '^\d{4}$') as ultima_larga;
```

Regla «max de 4 dígitos | max de las largas», como en la previa b de la §0045: si `ultima_larga` no es `20261003004736`, **detente** y avisa.

- Si sale `false | false | false | 0047 | 20261003004736`, la 0047 ya está aplicada: pasa a la verificación.
- Si `tienda_encendida` sale en `true`, **detente**: la cadena se aplica con la tienda apagada (Etapa A).

**c) Informativos.** No detienen nada. Producción no tiene clientas: se esperan `0 | 0`, o solo pedidos de prueba.

```sql
select (select count(*) from public.pagos where estado = 'pendiente' and cerrado_en is null) as pagos_pendientes,
       (select count(*) from public.comprobantes where estado_revision = 'en_revision') as comprobantes_en_revision;
```

**d) Las funciones que la 0047 redefine, como las dejó la cadena.** El md5 **normalizado** (sin espacios, tabuladores ni saltos de línea) del cuerpo de cada una es el de su definición de la 0036 (`_premisa_aviso_pedido` es `_premisa_aviso`, que la 0039 renombró). Normalizado, para que no estorbe la deriva de formato que tienen algunas funciones en producción. Esperado: **ninguna fila**. Si sale alguna con `otra definición`, alguien cambió esa función en producción: **detente** y avisa. Con la 0047 ya aplicada salen las 8.

```sql
with esperadas(firma, md5) as (values
  ('public._comprobantes_antes_insertar()', '1d4f32b45a2732656a5117ca5ab5fc5e'),
  ('public._premisa_aviso_pedido(public.avisos)', '84b45f112c16ce70e111ba763e15ae12'),
  ('public.adjuntar_comprobante_panel(uuid,text,text,text,date)', '090e4f829122d09d95d008ee14e80484'),
  ('public.aprobar_revision(uuid,uuid[],numeric,text,text,date)', 'e223e1be1a4cf576bec827139868293a'),
  ('public.cerrar_revision_sin_aviso(uuid,text,text)', '892b56a3cae959c6d910f6028731198b'),
  ('public.liberar_reservas_vencidas()', '1279786a5cd88b18b542899a7ba4cefb'),
  ('public.mi_pedido(text,text,uuid)', '8439803d4065eabf3825607ad8f27ece'),
  ('public.rechazar_revision(uuid,uuid[],text,text,numeric)', '4adc22f19c81eed2a15eb2707f825359')
)
select e.firma, case when p.oid is null then 'falta' else 'otra definición' end as problema
  from esperadas e
  left join pg_proc p on p.oid = to_regprocedure(e.firma)
 where p.oid is null or md5(regexp_replace(p.prosrc, '[ \t\n\r]+', '', 'g')) <> e.md5
 order by 1;
```

### Aplicar

Lo hace `antes-de-encender.sh`: respaldo del día, previas y `psql --single-transaction -v ON_ERROR_STOP=1` sobre la copia fijada de la 0047. Registra la versión `0047` en `supabase_migrations.schema_migrations` y termina con la verificación. La migración es re-ejecutable: si se corre dos veces, el resultado es el mismo. Espera hasta 5 segundos por cada candado; si el proceso de cada hora (al minuto :00) o los recordatorios (al minuto :15) tienen tomada una fila, la migración se cae sin dejar nada a medias y se vuelve a correr.

### Verificación (solo lectura)

**1. La marca y la espera.** Esperado: `true | timestamp with time zone | 72`.

```sql
select a.attname is not null as marca,
       format_type(a.atttypid, a.atttypmod) as tipo,
       public._config('plazos')->>'sin_intentos_espera_horas' as espera_horas
  from (select 1) uno
  left join pg_attribute a on a.attrelid = 'public.pagos'::regclass
                          and a.attname = 'clienta_escribio_en' and not a.attisdropped;
```

**2. Permisos de las funciones.** Las nuevas y las redefinidas. Nadie de fuera (`anon`) ejecuta ninguna. El panel (`authenticated`) ejecuta `registrar_clienta_escribio`, `rechazar_revision`, `cerrar_revision_sin_aviso`, `aprobar_revision` y `adjuntar_comprobante_panel`; cada una revisa adentro el rol del personal. El servidor (`service_role`) ejecuta esas cinco, `liberar_reservas_vencidas` y `mi_pedido` (que el panel no ejecuta), como desde la 0036. Las internas (`_pago_sin_subida`, `_regla_vencida_aplicada`, `_preventa_caida`, `_limite_saldo_vencido`, `_comprobantes_antes_insertar` y `_premisa_aviso_pedido`) no las ejecuta nadie. Esperado: **ninguna fila**. Cada fila dice qué permiso sobra o falta.

```sql
with esperadas(firma, panel, servidor) as (values
  ('public._pago_sin_subida(uuid)', false, false),
  ('public._regla_vencida_aplicada(uuid)', false, false),
  ('public._preventa_caida(uuid)', false, false),
  ('public._limite_saldo_vencido(uuid)', false, false),
  ('public._comprobantes_antes_insertar()', false, false),
  ('public._premisa_aviso_pedido(public.avisos)', false, false),
  ('public.liberar_reservas_vencidas()', false, true),
  ('public.mi_pedido(text,text,uuid)', false, true),
  ('public.registrar_clienta_escribio(uuid,timestamptz,text)', true, true),
  ('public.rechazar_revision(uuid,uuid[],text,text,numeric)', true, true),
  ('public.cerrar_revision_sin_aviso(uuid,text,text)', true, true),
  ('public.aprobar_revision(uuid,uuid[],numeric,text,text,date)', true, true),
  ('public.adjuntar_comprobante_panel(uuid,text,text,text,date)', true, true)
)
select e.firma, x.problema
  from esperadas e
  cross join lateral (select to_regprocedure(e.firma) as oid) p
  cross join lateral (values
    (case when p.oid is null then 'falta' end),
    (case when has_function_privilege('anon', p.oid, 'execute') then 'anon la ejecuta' end),
    (case when has_function_privilege('authenticated', p.oid, 'execute') <> e.panel
          then case when e.panel then 'authenticated ya no la ejecuta' else 'authenticated la ejecuta' end end),
    (case when has_function_privilege('service_role', p.oid, 'execute') <> e.servidor
          then case when e.servidor then 'service_role ya no la ejecuta' else 'service_role la ejecuta' end end)
  ) as x(problema)
 where x.problema is not null
 order by 1, 2;
```

**3. Huella por función.** El md5 del cuerpo de cada función, el mismo que da el archivo de la 0047, y sus atributos (como en la §0045). Se compara función por función, como en la §0046. Vale justo después de la 0047: una migración posterior que redefina alguna de estas funciones lo dice en su sección. Esperado: **ninguna fila**.

```sql
with esperadas(firma, md5, atributos) as (values
  ('public._pago_sin_subida(uuid)', 'e03cf79daf1d11b65f5172e8e043d69f', 'definer stable search_path="" lenguaje=sql strict=false devuelve=boolean argumentos=p_pago_id uuid'),
  ('public._regla_vencida_aplicada(uuid)', '63e79f2d86d2f2232825601779f65fd2', 'definer stable search_path="" lenguaje=sql strict=false devuelve=text argumentos=p_pedido_id uuid'),
  ('public._preventa_caida(uuid)', '2cb3b5654e36c99b88211a4128be9466', 'definer stable search_path="" lenguaje=sql strict=false devuelve=boolean argumentos=p_pedido_id uuid'),
  ('public._limite_saldo_vencido(uuid)', 'eaf1e10c1be773d5d48f1461009beac3', 'definer stable search_path="" lenguaje=sql strict=false devuelve=date argumentos=p_pago_id uuid'),
  ('public._comprobantes_antes_insertar()', '0d5171461217d1465119467945e0f81b', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=trigger argumentos='),
  ('public.registrar_clienta_escribio(uuid,timestamptz,text)', '547c34b3134088336516749c2f0dbb20', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pago_id uuid, p_escribio_en timestamp with time zone, p_nota text'),
  ('public.liberar_reservas_vencidas()', '3c97d39ece3db64779f4603fb0ca40ad', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=integer argumentos='),
  ('public.mi_pedido(text,text,uuid)', '4821605bfa8bbf39fe794b9c3ca64769', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_numero text, p_token text, p_auth_uid uuid'),
  ('public.rechazar_revision(uuid,uuid[],text,text,numeric)', 'b4af0efea08ddbab01f7eca5e3e5f0f9', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pago_id uuid, p_comprobante_ids uuid[], p_motivo text, p_tipo text DEFAULT ''otro''::text, p_faltante numeric DEFAULT NULL::numeric'),
  ('public.cerrar_revision_sin_aviso(uuid,text,text)', '1859e31fe8ca81342d37f6edec2587db', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pago_id uuid, p_motivo text, p_nota text'),
  ('public._premisa_aviso_pedido(public.avisos)', '6e0db4c3e9b7d3fe569d864882c115de', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=boolean argumentos=p_aviso avisos'),
  ('public.aprobar_revision(uuid,uuid[],numeric,text,text,date)', 'b4985e92fc0ae7aef8401caabad123dd', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pago_id uuid, p_comprobante_ids uuid[], p_monto_recibido numeric, p_referencia text, p_modo text DEFAULT ''surtir''::text, p_fecha_transferencia date DEFAULT NULL::date'),
  ('public.adjuntar_comprobante_panel(uuid,text,text,text,date)', '8170be79e1f6b207e4ec3fcbcfba1706', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pago_id uuid, p_ruta text, p_nota text, p_sha256 text, p_fecha_transferencia date')
), reales as (
  select e.*, p.oid, md5(p.prosrc) as md5_real,
         concat_ws(' ', case when p.prosecdef then 'definer' else 'invoker' end,
                   case p.provolatile when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                   array_to_string(p.proconfig, ' '),
                   'lenguaje=' || (select l.lanname from pg_language l where l.oid = p.prolang),
                   'strict=' || p.proisstrict::text,
                   'devuelve=' || pg_get_function_result(p.oid),
                   'argumentos=' || pg_get_function_arguments(p.oid)) as atributos_reales
    from esperadas e
    left join pg_proc p on p.oid = to_regprocedure(e.firma)
)
select firma, case when oid is null then 'falta'
                   when md5_real <> md5 then 'otra definición'
                   else 'otros atributos: ' || atributos_reales end as problema
  from reales
 where oid is null or md5_real <> md5 or atributos_reales <> atributos
 order by 1;
```

**4. La vista «Esperando pago».** Con `security_invoker`; el panel la lee y la visitante no. Las clientas tienen el permiso, pero la vista solo da filas a la administradora y a la auxiliar. 20 columnas, y las dos últimas son las nuevas. Esperado: `true | true | false | 20 | clienta_escribio_en,sin_subida`.

```sql
select coalesce('security_invoker=on' = any (c.reloptions), false) as security_invoker,
       has_table_privilege('authenticated', c.oid, 'select') as panel_lee,
       has_table_privilege('anon', c.oid, 'select') as anon_lee,
       (select count(*)::int from pg_attribute a
         where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columnas,
       (select string_agg(u.attname, ',' order by u.attnum) from (
          select a.attname, a.attnum from pg_attribute a
           where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
           order by a.attnum desc limit 2) u) as ultimas_columnas
  from pg_class c
 where c.oid = 'public.v_pagos_esperando'::regclass;
```

**5. Nada se encendió.** Esperado: `36`.

```sql
select public.version_esquema();
```

**6. Los procesos programados.** El proceso de cada hora (cancela lo vencido, ahora con la marca y la espera) y los recordatorios, los dos activos. Esperado: dos filas, `liberar-reservas-saskesita | 0 * * * * | true` y `recordatorios-saskesita | 15 * * * * | true`.

```sql
select jobname, schedule, active from cron.job
 where jobname in ('liberar-reservas-saskesita', 'recordatorios-saskesita')
 order by jobname;
```

**6b) Las corridas del último día (informativo).** Esperado: `liberar-reservas-saskesita` una vez por hora y `recordatorios-saskesita` a los :15, todas con `succeeded`. Si alguna dice `failed`, revisa su `return_message` en `cron.job_run_details` antes de seguir.

```sql
select j.jobname, d.status, d.start_time
  from cron.job_run_details d
  join cron.job j using (jobid)
 where d.start_time > now() - interval '1 day'
 order by d.start_time desc
 limit 20;
```

**7. Invariantes del dinero (pedido confiable).** Va aquí porque la 0047 cambia cuándo se cancela un pedido y cuántos comprobantes puede adjuntar el panel. Corre la copia fijada `.superpowers/prod/0047/verificar/17-invariantes.sql`: el snippet con la I3 de la 0047 (commit `c184d1e`). Esperado: **vacío**. En la pila local, sin la limpieza, salen las mismas 2 filas I4 de los pedidos de ejemplo descritas en la §0045. Con la 0047, la I3 ya no cuenta en el tope de 8 los comprobantes que adjunta el panel; la copia fijada del snippet la vuelve a fijar B7. Con la 0047, además, el panel adjunta el saldo de una preventa que cayó por no liquidarse en un mixto que sigue vivo (pagado, en preparación, enviado…) y el pedido no pasa a `por_validar` mientras esa ronda espera revisión; la I1 del snippet vigente de la rama no la cuenta como «<estado> con un comprobante en revisión» (revisión 2 de B7-ter T1). La copia de `c184d1e` no la excluye y aquí basta: antes de la 0047 la base no acepta esa ronda (`PEDIDO_CERRADO`), así que justo después de aplicarla no puede haber ninguna.

### Etapa B (al encender)

- Los textos nuevos de los correos de pago (D7: rechazo de un tardío, cancelado con rechazos, cancelado sin intentos, recordatorio sin intentos y «Te queda 1 intento») van al abogado junto con los demás textos de §4.6.
- El texto nuevo del rechazo del saldo de una preventa que se canceló en un mixto que sigue vivo (B7-ter T1, revisión: «Tu preventa ya se canceló porque su saldo no se liquidó a tiempo. Si sí nos transferiste ese saldo, escríbenos por WhatsApp con tu comprobante: te devolvemos tu dinero.») va al abogado con los demás.
- La prueba de un correo real con Resend (B3 T17) solo se corre si el usuario la pide, desde su computadora y con su llave.
- Que `pg_cron` corra de verdad el proceso de cada hora y los recordatorios lo revisa B7 (T9); aquí basta la verificación 6.

### Reversa

**Orden:** primero se revierte el código, si ya se fusionó, y después la base. Si solo se revierte la base con el código nuevo publicado, «Esperando pago» falla (pide columnas que ya no existen) y «Me escribió a tiempo» también.

- La corre el script de la cadena (`antes-de-encender.sh`, modo reversa), de la 0050 hacia atrás. `reversa-0047.sql` no corre si la 0048 sigue aplicada.
- **No corre si hay un pago pendiente con la marca «Me escribió a tiempo».** Sin la 0047, el proceso de cada hora cancelaría ese pedido al vencer, y la marca se perdería con la columna. Antes de la reversa, resuelve esos pedidos desde el panel: adjunta y aprueba o rechaza el comprobante, o cancela el pedido. Para verlos:

  ```sql
  select pe.numero, g.id as pago_id, g.clienta_escribio_en, g.vence_en
    from public.pagos g join public.pedidos pe on pe.id = g.pedido_id
   where g.estado = 'pendiente' and g.clienta_escribio_en is not null
   order by g.vence_en;
  ```

- Regresa las 8 funciones redefinidas a su definición de la 0036, copiada literal, con los mismos permisos. `_premisa_aviso_pedido` vuelve al cuerpo de `_premisa_aviso` de la 0036, que la 0039 renombró.
- Vuelve a crear la vista `v_pagos_esperando` como la dejó la 0036, con sus permisos (drop y create, porque `create or replace` no quita columnas).
- Borra `registrar_clienta_escribio`, `_pago_sin_subida`, `_regla_vencida_aplicada`, `_preventa_caida`, `_limite_saldo_vencido`, la columna `pagos.clienta_escribio_en` y la clave `plazos.sin_intentos_espera_horas`.
- Los datos: los comprobantes que el panel adjuntó tras los topes y los pedidos ya cancelados se quedan; la auditoría de cada marca sigue en `auditoria_pedidos`. Con la 0036, un pedido sin intentos cuyo plazo ya venció se cancela en la siguiente corrida del proceso de cada hora, sin la espera de 72 horas.
- Es re-ejecutable.

**Verificación tras la reversa.** Dos consultas.

**i) Lo nuevo ya no está.** Esperado: `true | true | true | true`.

```sql
select not exists (select 1 from pg_attribute
                    where attrelid = 'public.pagos'::regclass and attname = 'clienta_escribio_en'
                      and not attisdropped) as sin_marca,
       to_regprocedure('public._pago_sin_subida(uuid)') is null
         and to_regprocedure('public._regla_vencida_aplicada(uuid)') is null
         and to_regprocedure('public._preventa_caida(uuid)') is null
         and to_regprocedure('public._limite_saldo_vencido(uuid)') is null
         and to_regprocedure('public.registrar_clienta_escribio(uuid,timestamptz,text)') is null as sin_funciones_nuevas,
       not coalesce(public._config('plazos') ? 'sin_intentos_espera_horas', false) as sin_espera,
       (select count(*) from pg_attribute
         where attrelid = 'public.v_pagos_esperando'::regclass and attnum > 0 and not attisdropped) = 18 as vista_de_antes;
```

**ii) Cada función, como antes de la 0047.** Las 8 que la reversa regresa, función por función: el md5 del cuerpo es el de su definición en la 0036, el mismo que da `reversa-0047.sql`. Los permisos, como en la 2. Esperado: **ninguna fila**. Cada fila dice qué función no volvió o qué permiso sobra o falta; con la 0047 todavía aplicada, salen las 8 con `otra definición`.

```sql
with esperadas(firma, md5, panel, servidor) as (values
  ('public._comprobantes_antes_insertar()', 'b260ada64f6d62dd66cc309613b177d3', false, false),
  ('public._premisa_aviso_pedido(public.avisos)', '28e620c7a1dcc722c554968c0a531180', false, false),
  ('public.adjuntar_comprobante_panel(uuid,text,text,text,date)', '2ddde344d70d942c7e71162d630a862c', true, true),
  ('public.liberar_reservas_vencidas()', 'a08e652240177c783aef01550ccfc8b4', false, true),
  ('public.mi_pedido(text,text,uuid)', 'b006770bd248bca6c3274ed8b4603e81', false, true),
  ('public.rechazar_revision(uuid,uuid[],text,text,numeric)', '3a17dcf6ebd645434bdfe8b13424adf4', true, true),
  ('public.cerrar_revision_sin_aviso(uuid,text,text)', '72c9800918dabfd1c3a3477e73d94645', true, true),
  ('public.aprobar_revision(uuid,uuid[],numeric,text,text,date)', '606203e935ce9cf92c5ee4220795a77e', true, true)
)
select e.firma, x.problema
  from esperadas e
  left join pg_proc p on p.oid = to_regprocedure(e.firma)
  cross join lateral (values
    (case when p.oid is null then 'falta' end),
    (case when md5(p.prosrc) <> e.md5 then 'otra definición' end),
    (case when has_function_privilege('anon', p.oid, 'execute') then 'anon la ejecuta' end),
    (case when has_function_privilege('authenticated', p.oid, 'execute') <> e.panel
          then case when e.panel then 'authenticated ya no la ejecuta' else 'authenticated la ejecuta' end end),
    (case when has_function_privilege('service_role', p.oid, 'execute') <> e.servidor
          then case when e.servidor then 'service_role ya no la ejecuta' else 'service_role la ejecuta' end end)
  ) as x(problema)
 where x.problema is not null
 order by 1, 2;
```

### Ensayo en local

Pila local desde cero con `supabase db reset` (0001 a 0047), con `pg_net`:

- La 0047 se aplicó dos veces más con `psql -v ON_ERROR_STOP=1`, después la reversa dos veces y después otras dos veces la 0047. Las 9 funciones (13 desde B7-ter), la vista y la clave quedaron con la misma huella que dejó el `db reset`, y tras la reversa sin la clave y con las 8 funciones y la vista de antes.
- `tests/integracion/reversa-0047.test.ts` prueba, en una transacción que se deshace, que:
  - la definición vigente de cada función antes de la 0047 es la de la 0036 (`_premisa_aviso_pedido` nació del rename de la 0039) y ninguna migración intermedia redefine la vista;
  - con la huella (md5 de `pg_get_functiondef` y permisos de las 13 funciones, `pg_get_viewdef` de la vista, la columna y la clave): la reversa da H0, la 0047 da H1, la 0047 otra vez da H1 y la reversa vuelve a H0;
  - tras la reversa cada función tiene el cuerpo exacto de la 0036 con los mismos permisos, y la vista es la de la 0036, con sus permisos y `security_invoker`;
  - la reversa no corre con un pago pendiente con la marca (un pago aprobado con la marca no la detiene) ni con la 0048 aplicada.
- `tests/integracion/runbook-0047.test.ts` corre en esa pila las previas a, b y c, la verificación 1 a 6 y la verificación tras la reversa (i y ii) tal como están escritas aquí. Dan lo esperado; la previa b da `false | false | false | 0047`, porque la 0047 ya estaba aplicada. Además, la prueba revisa que:
  - la previa a ve lo que falta (una función y una clave de `plazos`);
  - la previa b da `0046` si la última registrada es la 0046, como en producción antes de aplicar;
  - la 2 y la ii ven un permiso de más o de menos;
  - la 3 ve una función con otra definición;
  - los md5 de la 3 son los del archivo de la 0047, y los de la ii, los de la 0036;
  - la consulta de marcas vivas de la reversa lista el pago pendiente con la marca y no el aprobado.
- La 6b no da filas en la pila local, porque ahí `pg_cron` no deja corridas; la prueba solo revisa que la consulta corre. Que los procesos corran de verdad lo revisa B7.
- La 7 da las 2 filas I4 de los pedidos de ejemplo descritas en la §0045.
- B7-bis T1 (20-12-2026): `mi_pedido` ganó `preventa_vencida`. La 0047 nueva se aplicó dos veces sobre la pila con la 0050 y después la 0048, la 0049 y la 0050 dos veces cada una encima; el md5 de `mi_pedido` en la 3 es el nuevo. `tests/integracion/preventa-revertir-pena.test.ts` revisa la clave con la pena, sin ella, en un pago tardío, tras la reversa de la pena y en un mixto con otra preventa ya pagada. Revisión de T1 (ronda 2, 20-12-2026): la regla ya no depende solo del aviso del vencimiento, que `mantenimiento_diario` borra a los 180 días, y es `sin_pena` tras devolver sin pena. Se aplicó otra vez igual (la 0047 dos veces y encima la 0048, la 0049 y la 0050 dos veces cada una); el md5 de `mi_pedido` en la 3 es el nuevo. `preventa-revertir-pena.test.ts` corre `mantenimiento_diario` con el aviso envejecido 200 días y `preventa-plazo-nuevo.test.ts` (6b) revisa `sin_pena`.
- B7-ter T1 (21-12-2026): nace `_regla_vencida_aplicada` y `_comprobantes_antes_insertar` deja que el panel adjunte el saldo de una preventa caída en un mixto vivo. La 0047 se aplicó dos veces sobre la pila con la 0050 y encima la 0048, la 0049 y la 0050 dos veces cada una; los md5 de `_comprobantes_antes_insertar` y `mi_pedido` en la 3 son los nuevos y la nueva entra en la 2, la 3 y la i. `preventa-revertir-pena.test.ts` y `preventa-plazo-nuevo.test.ts` borran el aviso del vencimiento y revisan que la reversa de la pena y el plazo nuevo siguen la regla.
- B7-ter T1, revisión (21-12-2026): nacen `_preventa_caida` y `_limite_saldo_vencido`; cambian `rechazar_revision` y `_comprobantes_antes_insertar`, y `adjuntar_comprobante_panel` entra a la 0047 con el piso de la fecha. La 0047 se aplicó dos veces sobre la pila y encima la 0048, la 0049 y la 0050 dos veces cada una; los md5 de la 3 son los nuevos, las dos internas entran en la 2, la 3 y la i, y `adjuntar_comprobante_panel` entra en la d, la 2, la 3 y la ii. `preventa-revertir-pena.test.ts` revisa el rechazo del saldo de una preventa caída (también con otra preventa pagada al 100 %), el límite desde el vencimiento original y la fecha anterior a la compra.
- B7-ter T3 (21-12-2026): la 0048 redefine `_pedidos_escritura_directa` (de la 0037) para que la escritura directa del panel tampoco prepare ni envíe con saldo de preventa por liquidar (`SALDO_PREVENTA_PENDIENTE`). La 0048 se aplicó dos veces y encima la 0049 y la 0050 dos veces cada una; la función entra en la e, la 2, la 3 y la iii, y `reversa-0048.sql` la regresa desde la 0037. Lo prueba `tests/rls/pedido-confiable-escritura-directa.test.ts`.
- Las pruebas de las reversas de la 0046 corren antes `reversa-0047.sql` en su transacción, como el script de la cadena, que revierte de la 0050 hacia atrás.
- La regresión completa del cierre del bloque quedó en verde: unit, contract, integración, RLS, todos los proyectos de Playwright, la tienda encendida (también en el iPhone), la compilación y el presupuesto de rendimiento. Las cifras están en `saskesita/tests/MATRIZ-DE-PRUEBAS.md` y en el PR.

---

## §0048 · Postventa y dinero

Archivos: `saskesita/supabase/migrations/0048_postventa_dinero.sql` y su reversa, `saskesita/supabase/reversa/reversa-0048.sql`.

### Qué hace

Ordena lo que pasa después de la venta (cancelar, devolver, compensar) para que la tienda web haga lo que dicen los Términos y Condiciones (7.3, 7.4, 8.1 a 8.6, 9.1 a 9.4, 10.7 y 11.1) y la Política de devoluciones de `docs/legal/2026-12-16-textos-legales-para-abogado.md`.

- **Inventario sin recorte (FX-06, D14).** `ajustar_inventario` ya no recorta a 0 en silencio: si el ajuste deja el inventario debajo de 0 responde `STOCK_INSUFICIENTE`, y si lo deja debajo de lo apartado, `STOCK_APARTADO`. La bitácora guarda lo que de verdad se aplicó. La pantalla de inventario es solo de la administradora y el almacén; la función sigue abierta a todo el personal, porque la llegada de una preventa la usa la auxiliar.
- **Cancelar en camino (C/H17, D9, D10 y D11).** El panel cancela con una causa de una lista cerrada (antes del envío: «se dañó o se perdió antes de enviarla» o «error de inventario»; en camino, solo la administradora: «paquete perdido» con la constancia de lo que eligió la clienta, o «paquete que regresó»). A la clienta solo le llega una etiqueta fija; la nota interna se queda en la bitácora. Cancelar en camino ya no repone la pieza: el pedido queda en «Paquete por volver» (columna nueva `pedidos.regreso_pendiente_desde`, función `paquetes_por_volver`) hasta que alguien registra «Ya volvió» o «No volvió» (`registrar_regreso_paquete`).
- **Devolución con descuento por daño (C/H3, D1, D2, D4, D5 y D6).** «Solo podemos descontar el daño que podamos demostrar»: la administradora recibe la devolución con un descuento, su motivo y de 1 a 4 fotos (`recibir_devolucion_con_descuento`). El descuento tiene tope (`configuracion.devoluciones`, `{"descuento_dano_tope_pct": 20}`; se cambia en el panel cuando el abogado decida) y sale primero de lo pagado con saldo. Las fotos van al bucket privado nuevo `devoluciones` (4 MB, PNG, JPEG o WEBP; solo la administradora las ve) y se adjuntan al correo. La pieza dañada no vuelve al inventario salvo que se marque «Se puede volver a vender». `marcar_devolucion_recibida` sigue igual para quien recibe sin descuento.
- **Los puntos de una devolución parcial (B7 T4, revisión).** Al recibir una devolución de solo algunas piezas (con o sin descuento), la clienta pierde los puntos de lo que devolvió: queda con `floor((subtotal − lo cancelado) / 100)`, la regla de la 0036 («los renglones cancelados no suman»). El movimiento dice «Devolución SK-…» en su historial de puntos; si ya los había canjeado, su cuenta queda en negativo, igual que al cancelar (0031). Antes el pedido seguía entregado, el trigger de puntos no corría y se quedaba con ellos (1 punto = $1 de saldo). Lo encontró el mes simulado de B7. B7-bis T1: con el pedido sin liquidar (el mixto que volvió a esperar su preventa tras la reversa de la pena), la cuenta es la de `puntos_segun_estado_pedido` (E7b): solo lo vivo y pagado completo. Antes contaba la preventa sin pagar y la clienta que devolvía lo de existencia se quedaba con sus puntos.
- **Rechazar una devolución (C/H3, D2 y D3).** Una revocación se rechaza solo por «incompleta» o «sin empaque»; una reclamación, por «no procede», con la explicación que lee la clienta (`EXPLICACION_INVALIDA` si falta). «Pieza usada» queda solo en los datos de antes. El correo dice que la tienda le regresa sus piezas sin costo.
- **Cambiar a saldo a favor (C/H4, D7).** Mientras la transferencia no se haya hecho, la clienta puede pasar a saldo a favor desde «Mi pedido». B4-bis T16: también en el retraso que canceló el pedido entero (T&C 10.7); `_aplicar_eleccion` (0046) volvía a correr el bloque del retraso y respondía `OPCION_NO_DISPONIBLE`. Ahora ese bloque corre solo en la primera elección.
- **La bonificación, aparte (C/H5, D8).** `registrar_bonificacion_pedido` registra una compensación propia (causa nueva «bonificacion», con su supuesto: entrega tardía, cancelación de la tienda, paquetería o defecto), de al menos el 20 % y como máximo el 100 % de lo pagado, en dinero, fuera de la bolsa: no se descuenta de lo que se devuelve. La misma bonificación no se registra dos veces (índice `uq_compensaciones_bonificacion`); si se pide otra vez, la respuesta trae el monto y la base de la que ya estaba y el panel dice «Ya estaba registrada una bonificación de $X». Con piezas, la base es lo pagado por ellas (de una preventa sin liquidar, el anticipo; T&C 9.4) y en un renglón de varias piezas se eligen cuántas (B4-bis T16). Se borra `registrar_bonificacion`, la de antes, que la metía dentro de otra compensación.
- **La existencia de un mixto atrasado (C/H8, D12 y D13).** Lo de existencia que ya se envió de un pedido que espera la preventa se puede devolver sin esperar la preventa, con 5 días hábiles desde que la clienta lo recibió (columna nueva `pedidos.existencia_entregada_en`, que fija «Ya las recibí» o el panel con `marcar_existencia_entregada`).
- **Los correos de cancelación (C/H9, C/H10 y C/H15).** «Cancelaste tu compra», «Cancelamos tu pedido» y «Recibimos tu devolución» dicen el saldo a favor que se devolvió y hasta cuándo vale, y listan las opciones reales de cada compensación (también «en efectivo»). Las preventas que cancela el panel llevan causa cerrada y etiqueta fija.
- **Lo recibido de un pago incompleto (T14; T&C 8.3, 4.7 y 9.2).** Lo que llegó en una ronda rechazada por «monto incompleto» se guarda al rechazarla (columna nueva `comprobantes.recibido`, que llena un trigger) y cuenta en la bolsa y en su tope (`_recibido_sin_registrar`), así que toda cancelación lo devuelve. Al vencer el plazo nace la compensación «pago_incompleto» (causa nueva); si el pedido se reactiva, se anula. Por eso la 0048 toma `liberar_reservas_vencidas` y `aprobar_revision` de la 0047: la huella 3 de la §0047 las ve con «otra definición» después de la 0048.
- **Lo que dicen los correos y «Mi pedido» (B4-bis T17).** La preventa que el panel cancela por retraso dice «Tu preventa se retrasó más de 90 días de la fecha estimada.», sin afirmar que el proveedor no la surtió (T&C 6.11); el render de los avisos lleva el supuesto de la bonificación, para que su recordatorio de los 7 y 21 días diga el motivo; una nota de bonificación de más de 500 caracteres da `NOTA_LARGA` en lugar de `CONSTANCIA_REQUERIDA`; y «Mi pedido» dice de cuánto sería el saldo a favor antes de cambiar (`_mi_pedido_compensaciones` lleva `credito`, el mismo monto que pide el código).
- **Reponer la pieza (B4-bis T18; T&C 7.3, Política 5.1 y la Ayuda).** «Tú eliges: reposición de la pieza, si la hay, o reembolso». En una reclamación (defecto, faltante, pieza distinta o paquete perdido), el panel registra «Reponer la pieza» (`reponer_pieza`, nueva; administradora, auxiliar y almacén, los roles del envío). Saca la pieza del inventario con un movimiento ligado al pedido (`ajuste`, nota `reposicion_pieza`, que `cancelar_pedido` y el regreso del paquete no cuentan como venta); sin pieza disponible responde `STOCK_INSUFICIENTE` y el panel dice «No hay pieza para reponer: ofrece el reembolso». La reclamación queda «repuesta» (estado nuevo; columnas nuevas `devoluciones.repuesta_en`, `reposicion_piezas`, `reposicion_guia` y `reposicion_paqueteria`, con el CHECK `chk_devoluciones_reposicion`) y ya no se compensa ni se rechaza (`registrar_compensacion_manual` responde `OPCION_NO_DISPONIBLE`). A la clienta le llega «Te enviamos otra pieza» (aviso `reposicion_enviada`), con la guía si ya la hay; la guía se agrega después con la misma función, y sale otro aviso con ella. «Mi pedido» lo muestra (`_mi_pedido_cancelacion` lleva `reposiciones`). No mueve dinero: la bonificación de la 9.4 va por su camino y el envío lo paga la tienda. Un paquete perdido con reposición no se cancela (D10). Es idempotente. **Decisión (B4-bis T18b):** ya repuesto, cancelar el pedido por «paquete perdido» responde `REPOSICION_HECHA` («Ese paquete ya se repuso con otra pieza: no se puede reembolsar también…»): o la pieza nueva o el reembolso, no los dos. `registrar_compensacion_manual` queda libre a propósito: si la pieza nueva también se pierde, es la salida, con su constancia (sin la reclamación ya repuesta). El formulario «Reponer la pieza» arranca en 1 pieza por renglón (en 0 si la reclamación nombra varias, para que la dueña elija) y, en un mixto que espera la preventa con lo de existencia enviado, no ofrece la preventa. **Decisión pendiente para la dueña y el abogado (B5 T13, revisión; 0049):** en un mixto con lo de existencia enviado aparte y la preventa viva, el paquete en camino es solo el de la preventa; cancelar el pedido por «paquete perdido» o «paquete regresó» era una caída total que devolvía también lo de existencia (ya entregado, en camino o ya repuesto: la pieza nueva y además el reembolso). Ahora `cancelar_pedido_panel` responde `EXISTENCIA_YA_ENVIADA` («Lo de existencia de este pedido salió en otro envío: cancelar todo le devolvería también esas piezas…»). La salida: si se perdió, la reclamación del paquete de la preventa (reponer la pieza o «Registrar compensación» solo por lo de ella, con `registrar_compensacion_manual`); si regresó, reenviarlo. Cancelar solo la preventa ya en camino (devolver lo pagado por ella y su envío) todavía no existe: queda para la Etapa B.
- **Registrar el pago y compensar (B4-bis T16; T&C 8.3).** Con el pedido abierto es una caída total que devuelve todo. Si lo de existencia ya salió o se entregó (o el pedido va en camino), `aprobar_revision` responde `PEDIDO_ESTADO_NO_VALIDABLE`, la misma guarda de cancelar desde el panel: la clienta conserva esas piezas. Las salidas que sí existen (B4-bis T18b): aprobar el pago normal y devolver la preventa con la revocación cuando se reciba, o rechazar la ronda antes de que la clienta cancele. El panel ya no muestra «Registrar el pago y compensar» en ese caso y dice: «Lo de existencia ya salió: aprueba el pago; la preventa se devuelve con la revocación cuando la recibas.»
- **Sus candados (B4-bis T15).** Lo que llegó de un cargo de envío aparte que se cierra sin cobrarse también se ofrece (trigger nuevo `trg_pagos_cerrado_recibido` en `pagos`, con `_pagos_cerrado_recibido`), y el correo dice que es el envío aparte que ya no se cobra (si el cargo venció y la clienta volvió a pedir el envío aparte, dice que hay un cargo nuevo: `_render_aviso_pedido` lleva `pago_cerrado_motivo`). Al reactivar, lo anulado queda en la bitácora (`ANULAR_RECIBIDO`) y, si ya estaba «por transferir», la tienda recibe «no lo transfieras»; la tarjeta del panel lo advierte antes de aprobar. «Si todavía quieres tu pedido, no elijas» solo sale si el pedido de verdad se reactiva (`_pedido_reactivable`, nueva: la misma guarda de `aprobar_revision`). Una ronda posterior no puede bajar lo recibido ya ofrecido (`FALTANTE_INVALIDO`), y `registrar_compensacion_manual` (0036) ya no toma lo recibido sin registrar de un pedido vivo en un pago que sigue abierto (lo de un pago cerrado ya se ofreció y no se resta dos veces). Con el pedido ya cancelado, lo que se ofrece se topa con Bp menos lo que la tienda se quedó al cancelar (lo retenido por la pena L2 y, en la revocación total con lo de existencia ya enviado, el envío aparte que sí se prestó): la compensación de la cancelación ya incluyó lo recibido hasta ese momento y no se ofrece dos veces. En la revocación de la clienta, lo que llegó del saldo o del cargo va solo en «Cancelaste tu compra», sin otro correo por el mismo dinero. B4-bis T18b: con el pedido ya cancelado, una ronda posterior tampoco baja lo recibido aunque no haya «pago_incompleto» (toda cancelación ya lo ofreció: `FALTANTE_INVALIDO`; antes la bolsa quedaba negativa); la nota de lo que llegó de un cargo de envío aparte que venció dice que hay un cargo nuevo; y la bitácora de la bonificación guarda las piezas topadas en la cantidad de cada renglón, igual que la base. **Caso borde de «Cuánto falta»:** lo recibido es acumulado e incluye lo que ya se le devolvió. Si la «pago_incompleto» ya se transfirió y la clienta vuelve a pagar una parte que, con lo devuelto, llega al monto, ya no falta nada: no se rechaza por «monto incompleto» (`FALTANTE_INVALIDO`); se rechaza con «Otro…» o se usa «Registrar el pago y compensar». La ayuda del panel lo dice.
- **Lo que corrigió B7-ter (T1).**
  - **Si el recordatorio no salió, el plazo se recorre (T&C 4.2: «Te enviamos un recordatorio por correo 24 horas antes de que venza tu plazo»).** Si a un pago inicial por transferencia sí se le encoló vivo un recordatorio, o nunca se le encoló estando la tienda encendida (B7-quater T1: el proceso que los programa no corrió; cuenta si el pedido nació después de `pedido_confiable.activado_en` y su plazo daba para el recordatorio de 24 horas antes), y el del plazo vigente no se entregó (lo detuvo «Pausar los avisos», caducó, falló o no se programó), al vencer `liberar_reservas_vencidas` no cancela el pedido: recorre el plazo 24 horas (`plazos.recordatorio_horas_antes`) con un recordatorio nuevo, como ya hacía con el saldo de una preventa. Lo hace hasta dos veces y cada vez deja `RECORDATORIO_NO_ENTREGADO` en `procesos_incidencias`; a la tercera cancela como siempre. Con la tienda apagada el recordatorio nace descartado («inactivo») y el pedido vence como siempre; también el que nació con la tienda apagada. La nota de «Pausar los avisos» en «Configuración» lo dice. Revisión de T1: el motivo de esa cancelación ya no dice «48 h» si el plazo se recorrió («Venció el plazo para subir el comprobante (se recorrió porque su recordatorio no salió)»).
  - **«Ya existía» al registrar una devolución.** `registrar_devolucion_panel` devuelve `{devolucion_id, ya_existia}` (antes, el id a secas). Si ya había una solicitud abierta del pedido (la misma hora y tipo, o una devolución abierta), no crea otra y el panel lo dice en lugar de recargar como si la hubiera registrado.
  - **Las fechas que captura la dueña no pueden ser anteriores a la compra.** «La mandó el…» (`marcar_devolucion_enviada`) y la fecha de entrega en efectivo (`marcar_compensacion_transferida`) responden `FECHA_ANTERIOR_AL_PEDIDO` («La fecha no puede ser anterior a la compra.») si son de antes del minuto de la compra. La 0049 hace lo mismo con la fecha de la constancia al cancelar. Revisión de T1: también la hora del mensaje al registrar una devolución (`registrar_devolucion_panel`) y la hora del reclamo de una compensación manual (`registrar_compensacion_manual`) y de una bonificación (`registrar_bonificacion_pedido`).
  - **El anuncio de los enlaces cuenta solo lo suyo.** `anunciar_enlaces_pedidos_abiertos` inserta los avisos de una vez y devuelve justo los que insertó. Antes contaba también el aviso que otra transacción confirmaba con la misma clave durante la llamada. Lee los pedidos con `for key share`: si otra transacción borra un pedido mientras anuncia (solo lo hace la limpieza de pedidos de prueba), espera ese borrado y se salta el pedido, en lugar de fallar entero por la llave foránea de `avisos`.
- **Lo que corrigió B7-ter (T3).** La base tampoco deja preparar ni enviar un pedido con saldo de preventa por liquidar: `_pedidos_escritura_directa` (el trigger de la escritura directa del panel, 0037) responde `SALDO_PREVENTA_PENDIENTE` («No se puede enviar: hay saldo de preventa pendiente de liquidar.», el mismo texto que ya daba la acción de envíos) al pasar a «En preparación» o «Enviado» si una pieza de preventa tiene saldo. Antes solo revisaba el paso de estado. Ningún camino deja así un pedido: es la defensa de la base. Lo de existencia de un mixto sale por `enviar_lo_de_existencia`, que no pasa por el trigger.

**Funciones.** Redefine 24, cada una copiada completa desde su definición vigente: `ajustar_inventario` (0005), `cancelar_pedido` (0034), `_aplicar_eleccion` (0046; B4-bis T16: la huella 5 de la §0046 la ve con «otra definición» después de la 0048), `_mi_pedido_compensaciones` (0036; B4-bis T17), `_bolsa`, `_compensaciones_tope`, `_pagos_guarda`, `_vencer_preventa`, `_cancelar_renglones_preventa`, `cancelar_preventa_renglones`, `solicitar_devolucion`, `confirmar_recibido`, `registrar_devolucion_panel`, `marcar_devolucion_recibida`, `rechazar_devolucion`, `registrar_compensacion_manual`, `_mi_pedido_cancelacion`, `_render_aviso_pedido` (0036; la 0039 renombró la última), `liberar_reservas_vencidas` y `aprobar_revision` (0047). Las 3 últimas son de B7-ter T1, de la 0036: `anunciar_enlaces_pedidos_abiertos`, `marcar_devolucion_enviada` y `marcar_compensacion_transferida`. Y B7-ter T3 suma `_pedidos_escritura_directa` (0037). `registrar_devolucion_panel` pasa a devolver `jsonb` (B7-ter T1): la 0048 borra antes la que devuelve `uuid`, porque `create or replace` no cambia lo que devuelve una función. `cancelar_pedido_panel` cambia de firma (gana `p_nota_interna`) y `registrar_bonificacion` se borra. Crea 14: las 6 del panel (`registrar_regreso_paquete`, `paquetes_por_volver`, `recibir_devolucion_con_descuento`, `marcar_existencia_entregada`, `registrar_bonificacion_pedido` y `reponer_pieza`) y 8 internas que nadie de fuera ejecuta. `ajustar_inventario` pasa de `search_path = public` a `''`. Los permisos de las redefinidas no cambian. `version_esquema()` sigue en 36.

**Los dos órdenes.**

- Con el código nuevo y el SQL viejo, fallan las acciones nuevas del panel («Ya volvió», «Recibir con descuento», «Bonificación», «Ya las recibió», «Reponer la pieza») y cancelar, que ya manda la nota interna: piden funciones que todavía no existen. Por eso el SQL va primero.
- Con el SQL nuevo y el código viejo, fallan 3 acciones del panel: cancelar con texto libre (responde `MOTIVO_INVALIDO`), «Bonificación» (`registrar_bonificacion` ya no existe) y rechazar una devolución por «pieza usada» (`MOTIVO_INVALIDO`). Sin clientas y con la tienda apagada es aceptable (M17); el PR se fusiona al final de la cadena. Desde B7-ter, el código viejo tampoco conoce `FECHA_ANTERIOR_AL_PEDIDO` (muestra el mensaje general) y, si una devolución ya existía, recarga como si la hubiera registrado, como antes.

### Previas (solo lectura)

**a) Lo que la 0048 necesita.** Esperado: **ninguna fila**. Cada fila dice qué falta; si sale alguna, **detente**: falta una migración anterior.

```sql
select falta from (
  select f as falta from unnest(array[
    'public._render_aviso_pedido(public.avisos)', 'public.repartir_fila(uuid,boolean,integer,text)',
    'public.ajustar_inventario(uuid,integer,text,text)', 'public.cancelar_pedido(uuid,text)',
    'public._bolsa(uuid)', 'public._compensaciones_tope()',
    'public.solicitar_devolucion(text,text,uuid,text,uuid[])', 'public.confirmar_recibido(text,text,uuid)',
    'public.registrar_devolucion_panel(uuid,text,text,timestamp with time zone,uuid[],text)',
    'public.marcar_devolucion_recibida(uuid,text,text)', 'public.rechazar_devolucion(uuid,text,text)',
    'public._mi_pedido_cancelacion(uuid)', 'public._cancelar_renglones_preventa(uuid,uuid[],text,text)',
    'public.liberar_reservas_vencidas()', 'public.aprobar_revision(uuid,uuid[],numeric,text,text,date)',
    'public._vencer_preventa(uuid,uuid)', 'public._pagos_guarda()',
    'public.cancelar_preventa_renglones(uuid,uuid[],text,text)',
    'public.registrar_compensacion_manual(uuid,text,numeric,text[],text,timestamptz,uuid)',
    'public._aplicar_eleccion(uuid,text,text,text,text,text,timestamptz)',
    'public._mi_pedido_compensaciones(uuid,boolean)',
    'public.reponer_credito_pedido(uuid)', 'public._caida_total(uuid,text,text)',
    'public._pago_sin_subida(uuid)'
  ]) as f where to_regprocedure(f) is null
  union all
  select 'public.cancelar_pedido_panel(uuid,text,text,jsonb)'
   where to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb)') is null
     and to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)') is null
  union all
  select 'version_esquema() >= 36' where public.version_esquema() < 36
) x order by 1;
```

**b) Todavía no se aplicó.** Esperado: `true | true | true | false | 0047 | 20261003004736`.

```sql
select to_regprocedure('public.registrar_bonificacion_pedido(uuid,text,numeric,timestamptz,text,uuid[])') is null
         as sin_bonificacion_aparte,
       not exists (select 1 from pg_attribute
                    where attrelid = 'public.pedidos'::regclass and attname = 'regreso_pendiente_desde'
                      and not attisdropped) as sin_regreso,
       not exists (select 1 from storage.buckets where id = 'devoluciones') as sin_bucket,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida,
       (select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}$') as ultima,
       (select max(version) from supabase_migrations.schema_migrations where version !~ '^\d{4}$') as ultima_larga;
```

Regla «max de 4 dígitos | max de las largas», como en la previa b de la §0045: si `ultima_larga` no es `20261003004736`, **detente** y avisa.

- Si sale `false | false | false | false | 0048 | 20261003004736`, la 0048 ya está aplicada: pasa a la verificación.
- Si `tienda_encendida` sale en `true`, **detente**: la cadena se aplica con la tienda apagada (Etapa A).

**c) Lo que la 0048 cambia de sentido.** Esperado: `0 | 0 | 0`. Producción no tiene clientas, pero sí los pedidos de demostración de `0003_seed.sql` (#1004 `enviado` y #1005 `en_reparto`, si siguen así) y pedidos de prueba: la revisión previa de `antes-de-encender.sh` ofrece borrarlos antes (ver «Limpieza de los pedidos de prueba»), después corre esta lectura antes de la 0045 y se detiene sin aplicar nada si no da `0 | 0 | 0`. Si alguno no es 0, **detente** y revísalo antes:

- `en_camino`: un pedido enviado o en reparto se cancelaría con las reglas nuevas (solo la administradora, con causa cerrada y sin reponer hasta registrar que volvió);
- `bonificacion_vieja`: la bonificación de antes iba dentro de otra compensación; la 0048 la saca de la bolsa y borra `registrar_bonificacion`;
- `rechazos_pieza_usada`: «pieza usada» ya no es motivo de rechazo; las filas viejas siguen siendo válidas, pero conviene saber si hay.

```sql
select (select count(*) from public.pedidos where estado in ('enviado', 'en_reparto')) as en_camino,
       (select count(*) from public.compensaciones where monto_bonificacion > 0) as bonificacion_vieja,
       (select count(*) from public.devoluciones
         where estado = 'rechazada' and motivo_rechazo = 'pieza_usada') as rechazos_pieza_usada;
```

**d) Los nombres de los CHECKs.** La 0048 cambia tres CHECKs por su nombre. Esperado: **tres filas**, `compensaciones | compensaciones_causa_check`, `devoluciones | devoluciones_estado_check` y `devoluciones | devoluciones_motivo_rechazo_check`; antes de aplicar, con las 10 causas, los 4 estados y los 3 motivos de la 0036. Si falta alguna, **detente**: el CHECK tiene otro nombre y la 0048 dejaría el viejo.

```sql
select conrelid::regclass::text as tabla, conname, pg_get_constraintdef(oid) as definicion
  from pg_constraint
 where connamespace = 'public'::regnamespace
   and conname in ('compensaciones_causa_check', 'devoluciones_estado_check', 'devoluciones_motivo_rechazo_check')
 order by 1, 2;
```

**e) Las funciones que la 0048 redefine, como las dejó la cadena.** El md5 **normalizado** (sin espacios, tabuladores ni saltos de línea) del cuerpo de cada una es el de su definición de antes (0034, 0036, 0037, 0046 y 0047; `_render_aviso_pedido` es `_render_aviso` de la 0036, que la 0039 renombró). Normalizado, para que no estorbe la deriva de formato que tienen algunas funciones en producción. `ajustar_inventario` no entra: es una de las funciones con deriva de formato en producción y la 0048 la reescribe completa. Esperado: **ninguna fila**. Si sale alguna con `otra definición`, alguien cambió esa función en producción: **detente** y avisa. Con la 0048 ya aplicada salen las 23.

```sql
with esperadas(firma, md5) as (values
  ('public._aplicar_eleccion(uuid,text,text,text,text,text,timestamptz)', '69b07e6251ea4b2dac517ef571fb3f32'),
  ('public._bolsa(uuid)', '0677369dea9fd5e067429a380d6572b5'),
  ('public._cancelar_renglones_preventa(uuid,uuid[],text,text)', '58b6fdaa0e556776137736ca127dd573'),
  ('public._compensaciones_tope()', 'd6b17abab76b505c4a0ac7b90a283279'),
  ('public._mi_pedido_cancelacion(uuid)', '405bf660d47274264843a5116baf9b69'),
  ('public._mi_pedido_compensaciones(uuid,boolean)', '79e87d27f9104ecea013f08a915b9464'),
  ('public._pagos_guarda()', 'efaef732a74b2486df7a492cce857a6d'),
  ('public._pedidos_escritura_directa()', 'a8f3d611f991554609c5dea2b2a2e059'),
  ('public._render_aviso_pedido(public.avisos)', '2bc084d6bfb8916873a8436a1a2f7282'),
  ('public._vencer_preventa(uuid,uuid)', 'b3b77d49cd49f60fbf93ac6bab813810'),
  ('public.anunciar_enlaces_pedidos_abiertos(timestamptz)', 'f951c3c5ce3295b5f5cca500754bd14e'),
  ('public.aprobar_revision(uuid,uuid[],numeric,text,text,date)', 'f4ff8ccae5c8f2f20cd8b8cfb2184d43'),
  ('public.cancelar_pedido(uuid,text)', 'a7918b01f48e6ad64e3b094b96491d5c'),
  ('public.cancelar_preventa_renglones(uuid,uuid[],text,text)', '1c4e262dde7f8554b0fd2a4156c4e863'),
  ('public.confirmar_recibido(text,text,uuid)', '4cd56ec720ce98d6769359baba41635a'),
  ('public.liberar_reservas_vencidas()', '39718e0c95a5b2eecc79dc3677a35af3'),
  ('public.marcar_compensacion_transferida(uuid,text,text,text,timestamptz,text,text)', 'b0f558c2a0dc1bef390f665cb1276326'),
  ('public.marcar_devolucion_enviada(uuid,text,timestamptz)', 'e46f7699a176c8d4037171a870a65bc4'),
  ('public.marcar_devolucion_recibida(uuid,text,text)', '7b4da2da493d415ac5e82de3d72dd18a'),
  ('public.rechazar_devolucion(uuid,text,text)', '43dc823d5f41e81f415b05dbdfa3c5db'),
  ('public.registrar_compensacion_manual(uuid,text,numeric,text[],text,timestamptz,uuid)', '0bc913b2cf04a710f9fce20b122b74c1'),
  ('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)', 'fc7213eec0fb1006d6a78e06449b57b6'),
  ('public.solicitar_devolucion(text,text,uuid,text,uuid[])', '1cbc63e254c0b4540478790e17479688')
)
select e.firma, case when p.oid is null then 'falta' else 'otra definición' end as problema
  from esperadas e
  left join pg_proc p on p.oid = to_regprocedure(e.firma)
 where p.oid is null or md5(regexp_replace(p.prosrc, '[ \t\n\r]+', '', 'g')) <> e.md5
 order by 1;
```

### Aplicar

Lo hace `antes-de-encender.sh`: respaldo del día, previas y `psql --single-transaction -v ON_ERROR_STOP=1` sobre la copia fijada de la 0048. Registra la versión `0048` en `supabase_migrations.schema_migrations` y termina con la verificación. La migración es re-ejecutable: si se corre dos veces, el resultado es el mismo. Espera hasta 5 segundos por cada candado; si el proceso de cada hora (al minuto :00) o los recordatorios (al minuto :15) tienen tomada una fila, la migración se cae sin dejar nada a medias y se vuelve a correr.

### Verificación (solo lectura)

**1. Los objetos nuevos.** Las 13 columnas, los CHECKs, el índice, la clave del tope, el bucket con su política, los 2 triggers de comprobantes y el de pagos. Esperado: **ninguna fila**; cada fila dice qué falta. La clave vale 20 justo después de aplicar; si la administradora ya cambió el tope en el panel, esa fila no es un problema.

```sql
select falta from (
  select c as falta from unnest(array[
    'pedidos.regreso_pendiente_desde', 'pedidos.existencia_entregada_en',
    'devoluciones.descuento_dano', 'devoluciones.descuento_motivo', 'devoluciones.fotos_dano',
    'devoluciones.descuento_retenido_pago', 'devoluciones.descuento_retenido_saldo',
    'compensaciones.bonificacion_supuesto', 'comprobantes.recibido',
    'devoluciones.repuesta_en', 'devoluciones.reposicion_piezas', 'devoluciones.reposicion_guia',
    'devoluciones.reposicion_paqueteria'
  ]) as c
   where not exists (select 1 from pg_attribute a
                      where a.attrelid = ('public.' || split_part(c, '.', 1))::regclass
                        and a.attname = split_part(c, '.', 2) and not a.attisdropped)
  union all
  select k from unnest(array['chk_devoluciones_descuento_completo', 'chk_compensaciones_bonificacion',
                             'chk_devoluciones_reposicion']) as k
   where not exists (select 1 from pg_constraint where connamespace = 'public'::regnamespace and conname = k)
  union all
  select 'devoluciones_estado_check con repuesta'
   where not exists (select 1 from pg_constraint
                      where connamespace = 'public'::regnamespace and conname = 'devoluciones_estado_check'
                        and pg_get_constraintdef(oid) like '%''repuesta''%')
  union all
  select 'compensaciones_causa_check con bonificacion y pago_incompleto'
   where not exists (select 1 from pg_constraint
                      where connamespace = 'public'::regnamespace and conname = 'compensaciones_causa_check'
                        and pg_get_constraintdef(oid) like '%''bonificacion''%'
                        and pg_get_constraintdef(oid) like '%''pago_incompleto''%')
  union all
  select 'devoluciones_motivo_rechazo_check con no_procede'
   where not exists (select 1 from pg_constraint
                      where connamespace = 'public'::regnamespace and conname = 'devoluciones_motivo_rechazo_check'
                        and pg_get_constraintdef(oid) like '%''no_procede''%')
  union all
  select 'índice uq_compensaciones_bonificacion'
   where to_regclass('public.uq_compensaciones_bonificacion') is null
  union all
  select 'configuracion.devoluciones = {"descuento_dano_tope_pct": 20}'
   where public._config('devoluciones') is distinct from '{"descuento_dano_tope_pct": 20}'::jsonb
  union all
  select 'bucket devoluciones privado, de 4 MB y solo PNG, JPEG y WEBP'
   where not exists (select 1 from storage.buckets
                      where id = 'devoluciones' and not public and file_size_limit = 4194304
                        and allowed_mime_types @> array['image/png', 'image/jpeg', 'image/webp']
                        and cardinality(allowed_mime_types) = 3)
  union all
  select 'política devoluciones_select_administradora'
   where not exists (select 1 from pg_policies
                      where schemaname = 'storage' and tablename = 'objects'
                        and policyname = 'devoluciones_select_administradora')
  union all
  select 'trigger ' || t from unnest(array['trg_comprobantes_recibido', 'trg_comprobantes_recibido_cancelado']) as t
   where not exists (select 1 from pg_trigger where tgrelid = 'public.comprobantes'::regclass and tgname = t)
  union all
  select 'trigger trg_pagos_cerrado_recibido'
   where not exists (select 1 from pg_trigger
                      where tgrelid = 'public.pagos'::regclass and tgname = 'trg_pagos_cerrado_recibido')
) x order by 1;
```

**2. Permisos de las funciones.** Las nuevas, las redefinidas y la de firma nueva. Nadie de fuera (`anon`) ejecuta ninguna. El panel (`authenticated`) ejecuta las 16 que llama (cada una revisa adentro el rol del personal) y el servidor (`service_role`), esas mismas y las 5 que llaman la tienda web, el proceso de cada hora o el anuncio de los enlaces al encender. Las internas no las ejecuta nadie. Esperado: **ninguna fila**. Cada fila dice qué permiso sobra o falta.

```sql
with esperadas(firma, panel, servidor) as (values
  ('public._aplicar_eleccion(uuid,text,text,text,text,text,timestamptz)', false, false),
  ('public._bolsa(uuid)', false, false),
  ('public._cancelar_renglones_preventa(uuid,uuid[],text,text)', false, false),
  ('public._compensaciones_tope()', false, false),
  ('public._compensar_recibido(uuid,uuid,text,boolean)', false, false),
  ('public._comprobantes_recibido()', false, false),
  ('public._comprobantes_recibido_cancelado()', false, false),
  ('public._mi_pedido_cancelacion(uuid)', false, false),
  ('public._mi_pedido_compensaciones(uuid,boolean)', false, false),
  ('public._pagos_cerrado_recibido()', false, false),
  ('public._pagos_guarda()', false, false),
  ('public._pedidos_escritura_directa()', false, false),
  ('public._pedido_reactivable(uuid,uuid)', false, false),
  ('public._recibido_de_pago(uuid)', false, false),
  ('public._recibido_sin_registrar(uuid)', false, false),
  ('public._recibir_devolucion(uuid,text,text,numeric,text,text[],boolean)', false, false),
  ('public._render_aviso_pedido(public.avisos)', false, false),
  ('public._vencer_preventa(uuid,uuid)', false, false),
  ('public.cancelar_pedido(uuid,text)', false, true),
  ('public.confirmar_recibido(text,text,uuid)', false, true),
  ('public.anunciar_enlaces_pedidos_abiertos(timestamptz)', false, true),
  ('public.liberar_reservas_vencidas()', false, true),
  ('public.solicitar_devolucion(text,text,uuid,text,uuid[])', false, true),
  ('public.ajustar_inventario(uuid,integer,text,text)', true, true),
  ('public.aprobar_revision(uuid,uuid[],numeric,text,text,date)', true, true),
  ('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)', true, true),
  ('public.cancelar_preventa_renglones(uuid,uuid[],text,text)', true, true),
  ('public.marcar_compensacion_transferida(uuid,text,text,text,timestamptz,text,text)', true, true),
  ('public.marcar_devolucion_enviada(uuid,text,timestamptz)', true, true),
  ('public.marcar_devolucion_recibida(uuid,text,text)', true, true),
  ('public.marcar_existencia_entregada(uuid)', true, true),
  ('public.paquetes_por_volver()', true, true),
  ('public.rechazar_devolucion(uuid,text,text)', true, true),
  ('public.recibir_devolucion_con_descuento(uuid,numeric,text,text[],text,text,boolean)', true, true),
  ('public.registrar_bonificacion_pedido(uuid,text,numeric,timestamptz,text,uuid[])', true, true),
  ('public.registrar_compensacion_manual(uuid,text,numeric,text[],text,timestamptz,uuid)', true, true),
  ('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)', true, true),
  ('public.registrar_regreso_paquete(uuid,boolean,text)', true, true),
  ('public.reponer_pieza(uuid,jsonb,text,text)', true, true)
)
select e.firma, x.problema
  from esperadas e
  cross join lateral (select to_regprocedure(e.firma) as oid) p
  cross join lateral (values
    (case when p.oid is null then 'falta' end),
    (case when has_function_privilege('anon', p.oid, 'execute') then 'anon la ejecuta' end),
    (case when has_function_privilege('authenticated', p.oid, 'execute') <> e.panel
          then case when e.panel then 'authenticated ya no la ejecuta' else 'authenticated la ejecuta' end end),
    (case when has_function_privilege('service_role', p.oid, 'execute') <> e.servidor
          then case when e.servidor then 'service_role ya no la ejecuta' else 'service_role la ejecuta' end end)
  ) as x(problema)
 where x.problema is not null
 order by 1, 2;
```

**3. Huella por función.** El md5 del cuerpo de cada función, el mismo que da el archivo de la 0048, y sus atributos (como en la §0045). Vale justo después de la 0048: una migración posterior que redefina alguna de estas funciones lo dice en su sección. Esperado: **ninguna fila**.

```sql
with esperadas(firma, md5, atributos) as (values
  ('public._aplicar_eleccion(uuid,text,text,text,text,text,timestamptz)', 'df2a4bbf44daf2969a7f95df4c6a9948', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_comp_id uuid, p_opcion text, p_clabe text, p_titular text, p_banco text, p_elegido_por text, p_disponible_desde timestamp with time zone'),
  ('public._bolsa(uuid)', 'e2cb9c11ac18a48c621f113ad7ab6fe8', 'definer stable search_path="" lenguaje=sql strict=false devuelve=TABLE(r numeric, s numeric, kp numeric, ks numeric, sr numeric, bp numeric, bs numeric) argumentos=p_pedido_id uuid'),
  ('public._cancelar_renglones_preventa(uuid,uuid[],text,text)', 'f8c023c9d52d0d117d70f18a3bf417a8', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_item_ids uuid[], p_causa text, p_motivo text'),
  ('public._compensaciones_tope()', '7bc4bc447bf1dc3254233c40cf04e269', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=trigger argumentos='),
  ('public._compensar_recibido(uuid,uuid,text,boolean)', 'b2c1e0f615a297ff0047e4cada5a116e', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=uuid argumentos=p_pedido_id uuid, p_pago_id uuid, p_nota text, p_avisar boolean'),
  ('public._comprobantes_recibido()', '45c10dd634cc41c1e1789a0c10d9597d', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=trigger argumentos='),
  ('public._comprobantes_recibido_cancelado()', 'd540d9b2b82af442bad763e2e1baf50a', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=trigger argumentos='),
  ('public._mi_pedido_cancelacion(uuid)', 'ef20ac920645d8ba589aca40eedbd25c', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid'),
  ('public._mi_pedido_compensaciones(uuid,boolean)', '2e827147b2421b17de3cb6ce932ec532', 'definer stable search_path="" lenguaje=sql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_por_sesion boolean'),
  ('public._pagos_cerrado_recibido()', '4b4c9d580f7abd021a9148ad5acbea1c', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=trigger argumentos='),
  ('public._pagos_guarda()', 'ccbaac47699e8397dcb1d042d07f10a9', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=trigger argumentos='),
  ('public._pedidos_escritura_directa()', 'ff71bfe4d031cbf4a8ca703bba9c0c8a', 'invoker volatile search_path="" lenguaje=plpgsql strict=false devuelve=trigger argumentos='),
  ('public._pedido_reactivable(uuid,uuid)', '7ba95a8c337d7f2fc51ead46d8c5bd04', 'definer stable search_path="" lenguaje=sql strict=false devuelve=boolean argumentos=p_pedido_id uuid, p_pago_id uuid'),
  ('public._recibido_de_pago(uuid)', 'e7083e576f40be15535e4e226951dccd', 'definer stable search_path="" lenguaje=sql strict=false devuelve=numeric argumentos=p_pago_id uuid'),
  ('public._recibido_sin_registrar(uuid)', '777d8ecc81afdee338b7a7782b2abbc8', 'definer stable search_path="" lenguaje=sql strict=false devuelve=numeric argumentos=p_pedido_id uuid'),
  ('public._recibir_devolucion(uuid,text,text,numeric,text,text[],boolean)', '2535af785fb1f8eb5e30b3e6203cd1c9', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_devolucion_id uuid, p_nota text, p_punto_entrega text, p_descuento numeric, p_motivo text, p_fotos text[], p_reingresar boolean'),
  ('public._render_aviso_pedido(public.avisos)', '711d43efdb58c68929e17d018e5fdc26', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_aviso avisos'),
  ('public._vencer_preventa(uuid,uuid)', '4db8926b85c69e1fad7a3e890378627c', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=text argumentos=p_pedido_id uuid, p_pago_id uuid'),
  ('public.ajustar_inventario(uuid,integer,text,text)', '67ee1ad917819e80478f7480570d8cdd', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_variante_id uuid, p_delta integer, p_motivo text DEFAULT ''ajuste''::text, p_nota text DEFAULT NULL::text'),
  ('public.anunciar_enlaces_pedidos_abiertos(timestamptz)', '77ffa9fd8bd47198f615338af86f1bbf', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=integer argumentos=p_desde timestamp with time zone'),
  ('public.aprobar_revision(uuid,uuid[],numeric,text,text,date)', '9a1bd4a85651d3db50326dd93c65a162', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pago_id uuid, p_comprobante_ids uuid[], p_monto_recibido numeric, p_referencia text, p_modo text DEFAULT ''surtir''::text, p_fecha_transferencia date DEFAULT NULL::date'),
  ('public.cancelar_pedido(uuid,text)', '58172a9c0e170efcc3cd89efafe0eb48', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_motivo text'),
  ('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)', '7440903c71042f676f48838909f4a816', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_motivo text, p_destino text DEFAULT ''ofrecer_eleccion''::text, p_constancia jsonb DEFAULT NULL::jsonb, p_nota_interna text DEFAULT NULL::text'),
  ('public.cancelar_preventa_renglones(uuid,uuid[],text,text)', '2a823bf6a55f590d81187baaf95633f0', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_item_ids uuid[], p_causa text, p_motivo text'),
  ('public.confirmar_recibido(text,text,uuid)', '92f0ae13c59e60bb25a88c0faf1d7c97', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_numero text, p_token text, p_auth_uid uuid'),
  ('public.liberar_reservas_vencidas()', '3a8244bb927c29cabb0a4e908722493f', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=integer argumentos='),
  ('public.marcar_compensacion_transferida(uuid,text,text,text,timestamptz,text,text)', 'c69c307590af79e9f5f8f649188f707e', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_id uuid, p_referencia text, p_ruta text, p_medio text DEFAULT ''transferencia''::text, p_entregado_en timestamp with time zone DEFAULT NULL::timestamp with time zone, p_punto_entrega text DEFAULT NULL::text, p_nota text DEFAULT NULL::text'),
  ('public.marcar_devolucion_enviada(uuid,text,timestamptz)', '26068904b2f2a569a1ecdf723f598d09', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_devolucion_id uuid, p_guia text, p_enviado_en timestamp with time zone'),
  ('public.marcar_devolucion_recibida(uuid,text,text)', '17c885b41f100dd7607f41526a207ca5', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_devolucion_id uuid, p_nota text, p_punto_entrega text DEFAULT NULL::text'),
  ('public.marcar_existencia_entregada(uuid)', '62883f98d918838ce6a53218e44753d0', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid'),
  ('public.paquetes_por_volver()', '386db12e34809463fa6c609c29bf3bb3', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=TABLE(pedido_id uuid, numero text, cancelado_en timestamp with time zone, regreso_pendiente_desde timestamp with time zone, guia text, piezas integer) argumentos='),
  ('public.rechazar_devolucion(uuid,text,text)', '9c51dbb9b0be6c5742cab8e10c3ea966', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_devolucion_id uuid, p_motivo text, p_nota text'),
  ('public.recibir_devolucion_con_descuento(uuid,numeric,text,text[],text,text,boolean)', '11e75976445dd5f78bf9a2bf089be917', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_devolucion_id uuid, p_descuento numeric, p_motivo text, p_fotos text[], p_nota text, p_punto_entrega text DEFAULT NULL::text, p_reingresar boolean DEFAULT false'),
  ('public.registrar_bonificacion_pedido(uuid,text,numeric,timestamptz,text,uuid[])', '1615462e538396e3eebc135a1747e023', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_supuesto text, p_monto numeric, p_reclamado_en timestamp with time zone, p_nota text, p_item_ids uuid[] DEFAULT NULL::uuid[]'),
  ('public.registrar_compensacion_manual(uuid,text,numeric,text[],text,timestamptz,uuid)', '6312452168f4af9dabaa79d1b0fe81ed', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=uuid argumentos=p_pedido_id uuid, p_causa text, p_monto_de_pago numeric, p_opciones text[], p_nota text, p_reclamado_en timestamp with time zone DEFAULT NULL::timestamp with time zone, p_devolucion_id uuid DEFAULT NULL::uuid'),
  ('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)', '12e485939137b8c44c2493e70060897b', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_tipo text, p_origen text, p_avisado_en timestamp with time zone, p_item_ids uuid[], p_nota text'),
  ('public.registrar_regreso_paquete(uuid,boolean,text)', '238ff66165dbc63cb2116167c119fc78', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_volvio boolean, p_nota text'),
  ('public.reponer_pieza(uuid,jsonb,text,text)', '5b72dbc41d90285baf8f7977b1128b69', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_devolucion_id uuid, p_piezas jsonb DEFAULT NULL::jsonb, p_guia text DEFAULT NULL::text, p_paqueteria text DEFAULT NULL::text'),
  ('public.solicitar_devolucion(text,text,uuid,text,uuid[])', 'b24dcc1b2364c12d10e77d11ac4f0aac', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_numero text, p_token text, p_auth_uid uuid, p_codigo text, p_item_ids uuid[] DEFAULT NULL::uuid[]')
), reales as (
  select e.*, p.oid, md5(p.prosrc) as md5_real,
         concat_ws(' ', case when p.prosecdef then 'definer' else 'invoker' end,
                   case p.provolatile when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                   array_to_string(p.proconfig, ' '),
                   'lenguaje=' || (select l.lanname from pg_language l where l.oid = p.prolang),
                   'strict=' || p.proisstrict::text,
                   'devuelve=' || pg_get_function_result(p.oid),
                   'argumentos=' || pg_get_function_arguments(p.oid)) as atributos_reales
    from esperadas e
    left join pg_proc p on p.oid = to_regprocedure(e.firma)
)
select firma, case when oid is null then 'falta'
                   when md5_real <> md5 then 'otra definición'
                   else 'otros atributos: ' || atributos_reales end as problema
  from reales
 where oid is null or md5_real <> md5 or atributos_reales <> atributos
 order by 1;
```

**4. Lo que se fue.** La bonificación de antes y `cancelar_pedido_panel` de 4 argumentos ya no existen. Esperado: `true | true`.

```sql
select to_regprocedure('public.registrar_bonificacion(uuid,numeric,text)') is null as sin_bonificacion_vieja,
       to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb)') is null as sin_cancelar_de_4;
```

**5. Nada se encendió.** Esperado: `36 | false`.

```sql
select public.version_esquema() as version_esquema,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida;
```

**6. Invariantes del dinero (pedido confiable).** Va aquí porque la 0048 cambia la bolsa de cada pedido (la bonificación fuera, lo retenido por daño y lo recibido de un pago incompleto dentro). Corre la copia fijada `.superpowers/prod/0048/verificar/15-invariantes.sql`: el snippet vigente de la rama (la I9 lee `comprobantes.recibido`, que crea la 0048; la I1 no cuenta la ronda del saldo de una preventa caída en un pedido vivo, como se explica en la §0049). Esperado: **vacío**. En la pila local, sin la limpieza, salen las mismas 2 filas I4 de los pedidos de ejemplo descritas en la §0045.

**7. La tienda web responde.** Después de fusionar y del despliegue de Vercel, `/api/health` está en `ok` (lo revisa el script).

### Etapa B (al encender)

- Los textos nuevos de los correos (devolución recibida con descuento, rechazo de una devolución o de una reclamación, la bonificación, las cancelaciones con el saldo devuelto y el aviso de seguridad de los códigos) van al abogado junto con los demás; las líneas de la bonificación copian la 9.4 y la Política 3.3.
- El tope del descuento por daño (D1, T&C 8.5 «a definir con el abogado») se cambia en «Configuración» cuando el abogado decida; la verificación 1 dejará de dar 20.
- El plazo de 3 días hábiles para responder una bonificación es un proceso de la dueña: la tienda web no lo vigila.
- La prueba de un correo real con las fotos adjuntas solo se corre si el usuario la pide, desde su computadora y con su llave de Resend.

### Reversa

**Orden:** primero se revierte el código, si ya se fusionó, y después la base. Con el código se revierte también la I9 de `saskesita/supabase/snippets/invariantes_pedido_confiable.sql` (la de la 0048 lee `comprobantes.recibido`, que la reversa quita si está vacía). Si solo se revierte la base con el código nuevo publicado, fallan «Paquete por volver», «Recibir con descuento», «Bonificación», «Ya las recibió», «Reponer la pieza» y cancelar desde el panel.

- La corre el script de la cadena (`antes-de-encender.sh`, modo reversa), de la 0050 hacia atrás. `reversa-0048.sql` no corre si la 0049 sigue aplicada.
- **No corre con datos que las funciones de antes contarían mal.** No hay reversa con dinero de la 0048: si alguna de estas consultas da filas, se arregla hacia adelante (con una migración nueva), no con la reversa. Producción no tiene clientas: se esperan vacías.

  **Paquetes por volver.** Sin la 0048, nadie registraría que volvieron y la pieza no se repondría. Primero «Ya volvió» o «No volvió» en el panel.

  ```sql
  select numero, cancelado_en, regreso_pendiente_desde
    from public.pedidos
   where regreso_pendiente_desde is not null
   order by regreso_pendiente_desde;
  ```

  **Dinero de la 0048.** Una bonificación o un «pago incompleto» que no estén cancelados ni sin efecto (la bolsa de antes contaría la bonificación dentro de lo devuelto), una devolución con descuento por daño (la bolsa de antes no conoce lo retenido y lo volvería a devolver), lo recibido de un pago incompleto en un pedido sin cancelar (`comprobantes.recibido` en un pago sin aprobar: la bolsa de antes no lo cuenta y, al cancelar, nadie se lo ofrecería), o un paquete perdido ya repuesto con el pedido todavía sin entregar (B4-bis T18b: `cancelar_pedido_panel` de antes no conoce `REPOSICION_HECHA`, lo cancelaría por «paquete perdido» y ofrecería también el reembolso; si el pedido va en camino, ya que llegue la pieza nueva se marca «Entregado» en el panel y deja de salir; si sigue esperando su preventa (lo de existencia salió aparte), todavía no se puede marcar «Entregado»: la reversa espera a que la preventa salga y se entregue (o, si la preventa se cancela, a que lo de existencia quede «Entregado»)).

  ```sql
  select pe.numero, 'compensación ' || k.causa || ' (' || k.estado || ')' as que
    from public.compensaciones k join public.pedidos pe on pe.id = k.pedido_id
   where k.causa in ('bonificacion', 'pago_incompleto') and k.estado not in ('cancelada', 'sin_efecto')
  union all
  select pe.numero, 'devolución con descuento por daño de ' || d.descuento_dano
    from public.devoluciones d join public.pedidos pe on pe.id = d.pedido_id
   where d.descuento_dano is not null
  union all
  select distinct pe.numero, 'lo recibido de un pago incompleto, sin cancelar el pedido'
    from public.comprobantes c
    join public.pagos g on g.id = c.pago_id
    join public.pedidos pe on pe.id = g.pedido_id
   where c.recibido is not null and g.estado <> 'aprobado' and pe.estado <> 'cancelado'
  union all
  select distinct pe.numero, 'paquete perdido ya repuesto, con el pedido sin entregar'
    from public.devoluciones d join public.pedidos pe on pe.id = d.pedido_id
   where d.tipo = 'paquete_perdido' and d.estado = 'repuesta' and pe.estado not in ('cancelado', 'entregado')
   order by 1, 2;
  ```

  **Bolsas que quedarían negativas.** La bolsa de cada pedido con la fórmula de antes de la 0048 (`_bolsa` de la 0036): lo aprobado menos lo comprometido, sin lo recibido de un pago incompleto. Sale negativa si ese dinero ya se ofreció en una cancelación.

  ```sql
  select p.numero, b.bp, b.bs
    from public.pedidos p
    cross join lateral (
      select coalesce((select sum(coalesce(g.monto_recibido, g.monto)) from public.pagos g
                        where g.pedido_id = p.id and g.estado = 'aprobado'), 0)
           - coalesce((select sum(k.monto_de_pago) from public.compensaciones k
                        where k.pedido_id = p.id
                          and k.estado not in ('cancelada', 'sin_efecto', 'propuesta')), 0) as bp,
             coalesce(p.saldo_aplicado, 0)
           - coalesce((select sum(k.monto_de_saldo) from public.compensaciones k
                        where k.pedido_id = p.id
                          and k.estado not in ('cancelada', 'sin_efecto', 'propuesta')), 0)
           - coalesce((select sum(coalesce(sf.monto_original, sf.monto)) from public.saldos_a_favor sf
                        where sf.pedido_origen_id = p.id and sf.origen = 'otro'
                          and not exists (select 1 from public.compensaciones k where k.saldo_id = sf.id)), 0) as bs
    ) b
   where b.bp < 0 or b.bs < 0
   order by 1;
  ```

- Regresa las 24 funciones redefinidas a su definición de antes, copiada literal, con los mismos permisos: `ajustar_inventario` de la 0005 (con el recorte a 0 y `search_path = public`), `cancelar_pedido` de la 0034, 18 de la 0036 (`_render_aviso_pedido` vuelve al cuerpo de `_render_aviso` que la 0039 renombró; B7-ter suma `anunciar_enlaces_pedidos_abiertos`, `marcar_devolucion_enviada` y `marcar_compensacion_transferida`), `_pedidos_escritura_directa` de la 0037 (B7-ter T3), `_aplicar_eleccion` de la 0046 y `liberar_reservas_vencidas` y `aprobar_revision` de la 0047. `registrar_devolucion_panel` se borra antes de volver a crearla, porque vuelve a devolver `uuid`.
- Borra `cancelar_pedido_panel` de 5 argumentos y vuelve a crear la de 4 (texto libre) y `registrar_bonificacion`, como en la 0036 y con sus permisos.
- Borra las 14 funciones nuevas, los 2 triggers de comprobantes, el de pagos y la clave `devoluciones`.
- **Lo que tiene datos se queda**, porque las funciones de antes no lo leen: `pedidos.existencia_entregada_en`, `comprobantes.recibido` y `compensaciones.bonificacion_supuesto` (con su CHECK y su índice) se quitan solo si están vacías; los dos CHECKs vuelven a los de la 0036 solo si ninguna fila usa «bonificacion», «pago_incompleto» o «no_procede»; el bucket `devoluciones` y su política se quitan solo si no tienen fotos; lo de la reposición (B4-bis T18: las 4 columnas `repuesta_en`, `reposicion_piezas`, `reposicion_guia` y `reposicion_paqueteria` con `chk_devoluciones_reposicion`) se quita, y `devoluciones_estado_check` vuelve al de la 0036, solo si ninguna reclamación quedó «repuesta». La reposición no movió dinero, así que no detiene la reversa, salvo la de un paquete perdido con el pedido todavía en camino (arriba, en «Dinero de la 0048»); si alguna se queda, su CHECK impide que las funciones de antes la compensen o la rechacen además. `regreso_pendiente_desde` y las columnas del descuento siempre se quitan: la guarda ya exigió que estén vacías.
- Los datos: los avisos ya encolados, los movimientos de inventario y la bitácora se quedan. Los pedidos cancelados en camino que ya se registraron siguen con su stock repuesto o dado de baja.
- Es re-ejecutable.

**Verificación tras la reversa.** Tres consultas.

**i) Lo nuevo ya no está.** Esperado: `true | true | true | true | true`.

```sql
select (select bool_and(to_regprocedure(f) is null) from unnest(array[
          'public.registrar_regreso_paquete(uuid,boolean,text)', 'public.paquetes_por_volver()',
          'public.recibir_devolucion_con_descuento(uuid,numeric,text,text[],text,text,boolean)',
          'public._recibir_devolucion(uuid,text,text,numeric,text,text[],boolean)',
          'public.marcar_existencia_entregada(uuid)',
          'public.registrar_bonificacion_pedido(uuid,text,numeric,timestamptz,text,uuid[])',
          'public._recibido_de_pago(uuid)', 'public._recibido_sin_registrar(uuid)',
          'public._compensar_recibido(uuid,uuid,text,boolean)', 'public._comprobantes_recibido()',
          'public._comprobantes_recibido_cancelado()', 'public._pagos_cerrado_recibido()',
          'public._pedido_reactivable(uuid,uuid)', 'public.reponer_pieza(uuid,jsonb,text,text)']) as f)
         as sin_funciones_nuevas,
       to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)') is null
         and to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb)') is not null
         and to_regprocedure('public.registrar_bonificacion(uuid,numeric,text)') is not null as firmas_de_antes,
       not exists (select 1 from pg_attribute a
                    where not a.attisdropped
                      and ((a.attrelid = 'public.pedidos'::regclass and a.attname = 'regreso_pendiente_desde')
                        or (a.attrelid = 'public.devoluciones'::regclass
                            and a.attname in ('descuento_dano', 'descuento_motivo', 'fotos_dano',
                                              'descuento_retenido_pago', 'descuento_retenido_saldo')))) as sin_columnas,
       not exists (select 1 from pg_trigger
                    where (tgrelid = 'public.comprobantes'::regclass
                           and tgname in ('trg_comprobantes_recibido', 'trg_comprobantes_recibido_cancelado'))
                       or (tgrelid = 'public.pagos'::regclass and tgname = 'trg_pagos_cerrado_recibido')) as sin_triggers,
       not exists (select 1 from public.configuracion where clave = 'devoluciones') as sin_clave;
```

**ii) Lo que se quedó porque tiene datos.** Informativo. Sin clientas se espera todo en `false`; cada `true` dice qué se quedó porque tiene datos (las funciones de antes no lo leen y se puede quitar a mano más tarde).

```sql
select exists (select 1 from pg_attribute where attrelid = 'public.pedidos'::regclass
                and attname = 'existencia_entregada_en' and not attisdropped) as existencia_entregada_en,
       exists (select 1 from pg_attribute where attrelid = 'public.comprobantes'::regclass
                and attname = 'recibido' and not attisdropped) as recibido,
       exists (select 1 from pg_attribute where attrelid = 'public.compensaciones'::regclass
                and attname = 'bonificacion_supuesto' and not attisdropped) as bonificacion_supuesto,
       exists (select 1 from pg_constraint where connamespace = 'public'::regnamespace
                and conname = 'compensaciones_causa_check'
                and pg_get_constraintdef(oid) like '%''bonificacion''%') as causas_nuevas,
       exists (select 1 from pg_constraint where connamespace = 'public'::regnamespace
                and conname = 'devoluciones_motivo_rechazo_check'
                and pg_get_constraintdef(oid) like '%''no_procede''%') as no_procede,
       exists (select 1 from storage.buckets where id = 'devoluciones') as bucket,
       exists (select 1 from pg_attribute where attrelid = 'public.devoluciones'::regclass
                and attname = 'repuesta_en' and not attisdropped) as reposicion;
```

**iii) Cada función, como antes de la 0048.** Las 24 que la reversa regresa y las 2 que vuelve a crear, función por función: el md5 del cuerpo es el de su definición de antes (0005, 0034, 0036, 0037, 0046 y 0047), el mismo que da `reversa-0048.sql`. Los permisos, como en la 2 (las 2 de la 0036, como `cancelar_pedido_panel` de hoy). Esperado: **ninguna fila**. Cada fila dice qué función no volvió o qué permiso sobra o falta; con la 0048 todavía aplicada, salen las 24 con `otra definición` y las 2 con `falta`.

```sql
with esperadas(firma, md5, panel, servidor) as (values
  ('public._aplicar_eleccion(uuid,text,text,text,text,text,timestamptz)', 'ad5aee895d2acfa071afd51f14f156ca', false, false),
  ('public._bolsa(uuid)', 'd7ce400219058b6e4c8a3fd9d3eece2d', false, false),
  ('public._cancelar_renglones_preventa(uuid,uuid[],text,text)', '43bb305bbbd507c057f2317a6f767b99', false, false),
  ('public._compensaciones_tope()', 'a851e64c3fbd69d8400648dee2000a75', false, false),
  ('public._mi_pedido_cancelacion(uuid)', 'de75a973120e8ad39c8659868bdf2a8c', false, false),
  ('public._mi_pedido_compensaciones(uuid,boolean)', '16b014ddf0eead2e5a68830e807ed442', false, false),
  ('public._pagos_guarda()', 'cbd4255f6c58a6e27d09b0bf3db9176c', false, false),
  ('public._pedidos_escritura_directa()', '7bcc62ea54f2edfd6334b174bd7e180e', false, false),
  ('public._render_aviso_pedido(public.avisos)', '4c85ce854e2628850fb8818474c55669', false, false),
  ('public._vencer_preventa(uuid,uuid)', 'e89fb9ecd8a2e1dad51c8eb74e6fd555', false, false),
  ('public.cancelar_pedido(uuid,text)', 'f4fad3b83661796f02fe6253c0b7fe88', false, true),
  ('public.confirmar_recibido(text,text,uuid)', '979b04c8ea818a9586d26b1645d95e0b', false, true),
  ('public.anunciar_enlaces_pedidos_abiertos(timestamptz)', 'cfd7544686eb9c79b1f9e29137b303ae', false, true),
  ('public.liberar_reservas_vencidas()', '3c97d39ece3db64779f4603fb0ca40ad', false, true),
  ('public.solicitar_devolucion(text,text,uuid,text,uuid[])', '12ff9e8df57e0d6927c4c2805a23ff29', false, true),
  ('public.ajustar_inventario(uuid,integer,text,text)', '006aed69150361c57b1f2741d71bad97', true, true),
  ('public.aprobar_revision(uuid,uuid[],numeric,text,text,date)', 'b4985e92fc0ae7aef8401caabad123dd', true, true),
  ('public.cancelar_pedido_panel(uuid,text,text,jsonb)', 'be28e941f1c0e280b5b2b3e3b28d971e', true, true),
  ('public.cancelar_preventa_renglones(uuid,uuid[],text,text)', 'b6f68a6ae13c7c4eceeb7ac45a832499', true, true),
  ('public.marcar_compensacion_transferida(uuid,text,text,text,timestamptz,text,text)', '133ef4757e78db4d9547b5dc978a5e97', true, true),
  ('public.marcar_devolucion_enviada(uuid,text,timestamptz)', '91ecec46371901b35ff45b9f869c3c01', true, true),
  ('public.marcar_devolucion_recibida(uuid,text,text)', 'a6a1489f1225dce7acf073544e6471ea', true, true),
  ('public.rechazar_devolucion(uuid,text,text)', '80efc37dc0f410643369f7a06351f06d', true, true),
  ('public.registrar_bonificacion(uuid,numeric,text)', '72828313132b7101f50256ce70de2321', true, true),
  ('public.registrar_compensacion_manual(uuid,text,numeric,text[],text,timestamptz,uuid)', '0241614a5b44c03e2e9a2749db9d6da1', true, true),
  ('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)', '88a0664ce6a3daf95f237d22660a3afb', true, true)
)
select e.firma, x.problema
  from esperadas e
  left join pg_proc p on p.oid = to_regprocedure(e.firma)
  cross join lateral (values
    (case when p.oid is null then 'falta' end),
    (case when md5(p.prosrc) <> e.md5 then 'otra definición' end),
    (case when has_function_privilege('anon', p.oid, 'execute') then 'anon la ejecuta' end),
    (case when has_function_privilege('authenticated', p.oid, 'execute') <> e.panel
          then case when e.panel then 'authenticated ya no la ejecuta' else 'authenticated la ejecuta' end end),
    (case when has_function_privilege('service_role', p.oid, 'execute') <> e.servidor
          then case when e.servidor then 'service_role ya no la ejecuta' else 'service_role la ejecuta' end end)
  ) as x(problema)
 where x.problema is not null
 order by 1, 2;
```

### Ensayo en local

Pila local desde cero con `supabase db reset` (0001 a 0048), con `pg_net`:

- La 0048 se aplicó dos veces más con `psql -v ON_ERROR_STOP=1`, después la reversa dos veces y después otras dos veces la 0048. Las funciones (cuerpo y permisos), las columnas, el bucket y la clave quedaron con la misma huella que dejó el `db reset`, y tras la reversa con las de antes. Al cerrar B4-bis (19-12-2026) se repitió desde otro `db reset`, con la huella de todo el esquema `public` (las 260 funciones con su cuerpo, permisos y configuración, las columnas, las restricciones, los índices, los triggers, las políticas, los buckets y la configuración): la 0048 cuatro veces dio la misma que el `db reset`, y la reversa dos veces, la misma entre sí (247 funciones: sin las 14 nuevas ni la de 5 argumentos, con las 2 de antes).
- `tests/integracion/reversa-0048.test.ts` prueba, en una transacción que se deshace, que:
  - la definición vigente de cada función antes de la 0048 es la que copia la reversa (0005, 0034, 0036, 0046 y 0047; `_render_aviso_pedido` nació del rename de la 0039);
  - con la huella (md5 de `pg_get_functiondef` y permisos de las funciones, las columnas, los CHECKs, el índice, la clave, el bucket, la política y los triggers): la reversa da H0, otra vez H0, la 0048 da H1, otra vez H1 y la reversa vuelve a H0;
  - tras la reversa cada función tiene el cuerpo exacto de su definición de antes con los mismos permisos (`ajustar_inventario`, con `search_path = public`), y los tres CHECKs son los de la 0036;
  - lo que tiene datos se queda (una columna con valores, un CHECK que una fila necesita, el bucket con una foto, lo de una reclamación repuesta) y la 0048 se vuelve a aplicar encima;
  - la reversa no corre con un paquete por volver, con una bonificación viva o ya transferida, con una devolución con descuento, con lo recibido de un pago incompleto en un pedido sin cancelar, con un paquete perdido ya repuesto en un pedido sin entregar (B4-bis T18b; B5 T13: el mensaje dice también qué esperar en un mixto que sigue esperando su preventa), con una bolsa que quedaría negativa ni con la 0049 aplicada.
- `tests/integracion/runbook-0048.test.ts` corre en esa pila las previas a, b, c y d, la verificación 1 a 5, las consultas de lo que detiene la reversa y la verificación tras la reversa (i, ii y iii) tal como están escritas aquí. Dan lo esperado; la previa b da `false | false | false | false | 0048`, porque la 0048 ya estaba aplicada. Además, la prueba revisa que:
  - la previa a ve lo que falta, la b da `0047` si la última registrada es la 0047, como en producción antes de aplicar, y la c cuenta un pedido en camino;
  - la 1 ve un trigger que falta, una clave distinta y un bucket público;
  - la 2 y la iii ven un permiso de más o de menos, y la 3 una función con otra definición;
  - los md5 de la 3 son los del archivo de la 0048, y los de la iii, los de la definición de antes;
  - las consultas de lo que detiene la reversa listan un paquete por volver, una bonificación viva, lo recibido de un pago incompleto en un pedido sin cancelar, un paquete perdido ya repuesto en un pedido sin entregar y una bolsa negativa, y que el párrafo «Dinero de la 0048» dice la salida también para un mixto que espera su preventa (B5 T13).
- La 6 da las 2 filas I4 de los pedidos de ejemplo descritas en la §0045.
- B7-bis T1 (20-12-2026): `_recibir_devolucion` cuenta los puntos de una devolución parcial con la condición de E7b. La 0048 nueva se aplicó dos veces y después la 0049 y la 0050 dos veces cada una encima; el md5 de `_recibir_devolucion` en la 3 es el nuevo. `tests/integracion/devolucion-parcial-puntos.test.ts` lo revisa con el mixto de vuelta tras la reversa de la pena.
- B7-ter T1 (21-12-2026): `liberar_reservas_vencidas` recorre el plazo si el recordatorio no salió, `registrar_devolucion_panel` devuelve `jsonb` con `ya_existia` y la 0048 redefine `anunciar_enlaces_pedidos_abiertos`, `marcar_devolucion_enviada` y `marcar_compensacion_transferida` (de la 0036). La 0048 nueva se aplicó dos veces y después la 0049 y la 0050 dos veces cada una encima; los md5 de la 3 son los nuevos, y las 3 entran en la e, la 2, la 3 y la iii. `reversa-0048.sql` borra la `registrar_devolucion_panel` de `jsonb` antes de volver a crear la de `uuid`, y regresa las 3 nuevas desde la 0036. Lo prueban `recordatorio-no-entregado.test.ts`, `devoluciones.test.ts`, `compensaciones-panel.test.ts` y `mantenimiento-acceso.test.ts` (también un borrado a la mitad del anuncio), y de punta a punta `transferencia-plazos.encendido.spec.ts` (con la bandeja en pausa, el plazo se recorre dos veces y a la tercera se cancela).
- B7-ter T1, revisión (21-12-2026): `registrar_devolucion_panel`, `registrar_compensacion_manual` y `registrar_bonificacion_pedido` responden `FECHA_ANTERIOR_AL_PEDIDO` con una hora anterior al minuto de la compra, y el motivo de la cancelación de `liberar_reservas_vencidas` ya no dice «48 h» si el plazo se recorrió. La 0048 se aplicó dos veces y encima la 0049 y la 0050 dos veces cada una; los md5 de esas 4 en la 3 son los nuevos. Lo prueban `devoluciones.test.ts`, `bonificacion-aparte.test.ts`, `bonificacion-y-reclamaciones.test.ts` y `recordatorio-no-entregado.test.ts`.
- B7-quater T1 (22-12-2026; D-c): `liberar_reservas_vencidas` también recorre el plazo de un pago por transferencia cuyo recordatorio nunca se encoló con la tienda encendida (el pedido nació después de `activado_en` y su plazo daba para el recordatorio). La 0048 se aplicó dos veces y encima la 0049 y la 0050 dos veces cada una; el md5 de `liberar_reservas_vencidas` en la 3 es el nuevo. Lo prueba `recordatorio-no-entregado.test.ts` (nunca encolado con la tienda encendida: se recorre; nacido con la tienda apagada o con un plazo más corto que el recordatorio: se cancela).
- Las pruebas de las reversas de la 0047 y la 0046 corren antes `reversa-0048.sql` en su transacción, como el script de la cadena, que revierte de la 0050 hacia atrás; antes dejan resueltos los datos que la detendrían (`tests/helpers/reversas.ts`).
- La regresión completa del cierre del bloque quedó en verde (B4, 18-12-2026, y otra vez tras las correcciones de B4-bis, 19-12-2026): unit, contract, integración, RLS, todos los proyectos de Playwright, la tienda encendida (también en el iPhone), la compilación y el presupuesto de rendimiento. Las cifras están en `saskesita/tests/MATRIZ-DE-PRUEBAS.md` y en el PR.

---

## §0049 · Preventas y «Avísame»

Archivos: `saskesita/supabase/migrations/0049_preventas_avisame.sql` y su reversa, `saskesita/supabase/reversa/reversa-0049.sql`.

### Qué hace

Hace que las preventas y «Avísame» cumplan lo que dicen los Términos y Condiciones (6.1, 6.9, 6.11, 6.12, 7.3, 8.1 a 8.3 y 10.7) de `docs/legal/2026-12-16-textos-legales-para-abogado.md`, y cierra los pendientes de B3, B4 y B4-bis sobre preventas.

- **La oferta por retraso solo termina con «ya llegó» (D/H01, D1; T&C 6.11 y 6.12).** «Si tu pieza llega antes de que elijas, la oferta termina»: se quita «Sí viene, con fecha». `descartar_oferta_retraso` acepta solo `ya_llego` (cualquier otro motivo da `MOTIVO_INVALIDO`) y exige la llegada registrada de cada pieza viva de la oferta (`LLEGADA_NO_REGISTRADA`); en la práctica la oferta termina sola al registrar la llegada. `compensaciones_descarte_motivo_check` pasa a `descarte_motivo = 'ya_llego'`: se agrega `NOT VALID` y se valida solo si no quedan filas viejas `si_viene_con_fecha` (la previa d las cuenta).
- **La fecha de una preventa con pedidos por llegar solo se mueve avisando (B/PV-02, D5; T&C 6.1).** Trigger nuevo `trg_productos_fecha_con_pedidos` (función `_productos_fecha_con_pedidos`, *security invoker*): si quien edita es la sesión del panel (`authenticated` o `anon`) y el producto tiene una preventa por llegar (un renglón de preventa sin cancelar y sin llegada, en un pedido `pendiente_pago`, `por_validar` o `preventa_anticipo`), responde `FECHA_CON_PEDIDOS`. Así la fecha solo cambia con «Cambiar fecha y avisar» (`cambiar_fecha_estimada`, 0040, *security definer*: el trigger la deja pasar), que manda el correo de la fecha nueva. Sin pedidos por llegar, la fecha se edita libre. El editor del panel ya bloquea el campo y dice cuántas piezas esperan.
- **«Avísame» no se pierde al reactivar (bug:avisame-reactivar, D7).** `_avisame_por_inventario` encola solo si la pieza se puede comprar (`_avisame_comprable`, 0039). Triggers nuevos `trg_productos_avisame` (función `_avisame_por_producto`: el producto vuelve a activo o cambia entre preventa y existencia estando activo) y `trg_variantes_avisame` (función `_avisame_por_variante`: la variante vuelve a activa). Reponer como lo hace la dueña (Inventario, devolución recibida, reserva liberada) también avisa. Con la tienda apagada el aviso queda descartado (`inactivo`), como siempre. «Pasar a existencia» no avisa a las suscripciones de preventa (D6).
- **Plazo nuevo para liquidar una preventa (B/PV-06, D2, D3, D4 y D9; T&C 6.9, viñeta «No aplicamos esta pena…», y aviso 4 «Siempre»).** `dar_plazo_nuevo_preventa(pedido, causa, nota)`, nueva, solo la administradora, con causa (`falla_nuestra` o `fuerza_mayor`) y nota de 5 a 500 caracteres; queda en la bitácora (`PLAZO_NUEVO_PREVENTA` o `SIN_PENA_PREVENTA`). Antes de la pena: 7 días desde hoy (fin del día, hora del Centro) más 3 de gracia, de la configuración; si ya tenía un plazo más largo, `sin_cambio`. Después de la pena (regla «retener»): si la pieza sigue, se revierte la pena y plazo nuevo; si ya no está, no hay pena y se le ofrece todo lo adelantado por esa preventa (compensación `no_liquidado`, reembolso o saldo a favor). Con la regla «saldo a favor» no hubo pena: `SIN_PENA`. `_revertir_pena_preventa` gana la bandera `saskesita.plazo_nuevo` (revierte sin fecha de transferencia y no reabre el pago como tardío) y, al revertir, cancela la «pago_incompleto» sin pagar de ese saldo. La compensación «sin pena» nace sin renglones: `_bolsa_caida` (0036) y `_compensar_recibido` (0048) ya no la restan otra vez como retenido en una caída posterior.
- **Pendientes de B3 y B4 (T12).** `_vencer_preventa` ya no rompe `chk_inventario_reservado_lte_actual` con una preventa pagada sin su pieza apartada (vende lo que hay y deja la incidencia `PREVENTA_PAGADA_SIN_PIEZA`); si la preventa se cae y la clienta ya pulsó «Ya las recibí», el pedido que se queda solo con lo de existencia pasa a «entregado» con `entregado_en = existencia_entregada_en` (T&C 8.1: los 5 días hábiles corren desde ahí), también en `_cancelar_renglones_preventa`; el `a_devolver` de los avisos (`_render_aviso_pedido`) suma lo recibido de rondas de «monto incompleto»; `tareas_hoy` cuenta la reclamación «repuesta» sin guía (enlace a `/panel/reembolsos`) y la cola nueva «preventas_sin_pieza» en la tarjeta «Preventas» de «Hoy».
- **Decisión (T12, punto 6; T&C 8.2 y 8.3).** La 8.2 promete que, con lo de existencia enviado y un comprobante del saldo en revisión, la clienta cancela su preventa escribiéndonos, y la 8.3 que se le devuelve lo que pagó por ella. No había salida (la clienta: `SOLO_PREVENTA_CANCELABLE`; el proveedor: `RENGLON_YA_LLEGO`; «Registrar el pago y compensar»: `PEDIDO_ESTADO_NO_VALIDABLE`). Ahora «Registrar el pago y compensar» del **saldo** en ese caso (`aprobar_revision`) registra el pago y cancela solo la preventa (revocación): el anticipo y lo recibido del saldo (de lo pagado y, si no alcanza, del saldo a favor aplicado), más el envío original que ya no se presta; lo de existencia se queda con ella. Fuera de ese caso, la guarda de la 0048 (B4-bis T16) sigue igual. Desde B5-bis T14 esa rama solo se dispara con la constancia de que la clienta lo pidió (la acción del panel de abajo); «Registrar el pago y compensar» a secas responde `PEDIDO_ESTADO_NO_VALIDABLE` sin tocar nada.
- **Cancelar solo la preventa como dicen los T&C 8.1 a 8.3 y 7.4 (B5-bis T14).** Con lo de existencia enviado aparte y la preventa sin enviar, «Mi pedido» («Cancelar solo mi preventa», con su código) la cancela también con el saldo ya aprobado (`pagado` o `en_preparacion`: `_cancelacion_clienta`, `_cancelar_renglones_preventa` y `_mi_pedido_cancelacion`); con un comprobante en revisión no hay botón y dice lo de la 8.2 («mientras revisamos un comprobante, escríbenos por WhatsApp o correo»). Se devuelve lo que pagó por la preventa (anticipo y saldo; la pieza vendida vuelve al inventario) y, si ya no queda nada por enviarle, el envío; ella elige reembolso o saldo a favor. En el panel, una sola acción, «Cancelar solo la preventa (la clienta lo pidió)» (`cancelar_solo_preventa_panel`, nueva; la administradora o la auxiliar), con la constancia de `cancelar_por_clienta_panel` (medio, fecha y hora del aviso, el teléfono que coincide y una nota; los mismos códigos), que queda en `compensaciones.constancia` y en la bitácora (`CANCELAR_SOLO_PREVENTA`, con el momento). Sirve en tres momentos: con el comprobante del saldo en revisión (solo la administradora: registra lo que llegó con «Registrar el pago y compensar», que solo cancela la preventa con la marca de esta acción, y los candados van pagos → pedido), con el saldo aprobado sin enviar y con el paquete de la preventa en camino o de vuelta (7.4, solo la administradora: el pedido sigue `enviado` con lo de existencia, pasa a «Paquetes por volver» y `registrar_regreso_paquete` y `paquetes_por_volver` reponen solo lo cancelado). «Tu cancelación cuenta desde que nos avisas»: los renglones quedan cancelados desde la fecha del aviso, que decide si llegó a tiempo. Con el saldo aprobado y lo de existencia sin enviar también se cancela solo la preventa (8.2: «ya verificamos tu anticipo»); lo de existencia sale con su envío, que no se devuelve. `EXISTENCIA_YA_ENVIADA` ya le dice a la dueña esta salida, y «Comprobantes» ya no ofrece «Registrar el pago y compensar» en ese caso: manda al pedido. Revisión de T14: con el saldo aprobado el pedido ya había ganado los puntos de la preventa y el trigger solo los quita al cancelar todo; ahora `_cancelar_renglones_preventa` quita los que sobran sobre lo que sigue vivo (movimiento «Cancelación de preventa …» y `cuenta_puntos`), así que no quedan puntos de una compra devuelta. En el 7.4 la guía del paquete que regresa queda en la bitácora (`guia_regreso`) y «Paquetes por volver» la muestra; la del pedido pasa a ser la de lo de existencia, que ella conserva. Ese camino (en camino) solo lo abre `cancelar_solo_preventa_panel` con su marca de transacción: «Cancelar mi compra» del panel (`cancelar_por_clienta_panel`) sigue en `PEDIDO_CERRADO`. Si con el comprobante del saldo en revisión llegó menos que el saldo, responde `SALDO_INCOMPLETO_SOLO_PREVENTA`, que dice la salida: rechazar la ronda por lo que falta y luego cancelar solo la preventa (lo que llegó también se le devuelve).
- **Dinero, inventario y correos de preventa (B5-bis T15).** Al revertir la pena (`_revertir_pena_preventa`, por el panel o con «Dar plazo nuevo y avisarle»), de una preventa pagada completa que el vencimiento vendió vuelve al inventario solo lo que de verdad se vendió (sus `venta_web` de ese pedido), apartado renglón por renglón; antes volvía la cantidad entera aunque a la pieza le faltara su apartado (legado de la 0036) y, al cancelar después, el inventario ganaba piezas. El correo del plazo nuevo (`dar_plazo_nuevo_preventa`) lleva `sin_subida` cuando la clienta ya no puede subir comprobantes (3 rechazos u 8 comprobantes, `_pago_sin_subida` de la 0047): el correo le dice que lo mande por WhatsApp antes de la fecha nueva, y sigue pidiendo solo lo que falta. El cron de avisos (`disparar_avisos`, 0036, cada 5 minutos) barre «Avísame»: si la reactivación del producto y la reposición fueron en dos transacciones a la vez y ningún disparo encoló, encola a quien sigue sin avisar, ya puede comprar (`_avisame_comprable`) y no tiene un aviso vivo; no duplica, no barre con la tienda apagada y no reintenta tras un aviso caído por algo que no se arregla solo (sin plantilla, sin destinatario, 8 errores). Si el barrido falla, se deshace solo él, queda la incidencia `BARRIDO_AVISAME` en `procesos_incidencias` y los demás avisos salen igual.
- **Textos del panel y de «Mi pedido» (B5-bis T16; sin SQL).** Tras «Dar plazo nuevo y avisarle», el aviso del panel dice hasta qué fecha es el plazo nuevo y si se le volvió a apartar la pieza, o que la pieza ya no estaba y cuánto se le ofreció devolver. El detalle del pedido deja de ofrecer el plazo nuevo con `SIN_PENA_PREVENTA` del saldo leído aparte de la bitácora (antes lo buscaba en sus 50 entradas más recientes). La bitácora dice la fecha del plazo nuevo y, en `ANULAR_RECIBIDO` al revertir la pena, que ese dinero vuelve a contar para el saldo. Con un comprobante en revisión y lo de existencia fuera, la ficha manda a «Cancelar solo la preventa (la clienta lo pidió)». La tarjeta de una propuesta de retraso enlaza a la preventa de su producto (`/panel/preventas/<producto>`): si llegaron piezas nuevas, se reparten en orden y la propuesta termina sola. «Mi pedido» dice «Te enviamos tu bonificación de $… el …» cuando se transfiere una bonificación, aparte de «Te devolvimos $… el …».
- **Detalles de la revisión de B4-bis (T13).** Tras un rebote y «Reabrir», la nueva elección de reembolso vuelve a avisar «Reembolso por transferir» a la tienda (`_aplicar_eleccion`: la clave lleva la hora de la elección). `cancelar_pedido_panel` mira `REPOSICION_HECHA` por envío, no por pedido, y en un mixto con lo de existencia enviado aparte y la preventa viva responde `EXISTENCIA_YA_ENVIADA` (la decisión pendiente para la dueña y el abogado está en la §0048, «Reponer la pieza»). «Mi pedido» dice «Te devolvimos $… el …» (`_mi_pedido_compensaciones` lleva `monto_transferir` y `transferido_en`; FX-01/12).
- **Detalles de la revisión de B5-bis (B6 T10; T&C 7.3, 7.4, 8.1, 8.7 y 6.9).** Con el paquete de la preventa todavía en camino (`enviado` o `en_reparto`), «Cancelar solo la preventa (la clienta lo pidió)» ya no ofrece dinero al cancelar: lo que pagó por la preventa y el envío nacen como compensaciones (con la constancia y su correo «Elige cómo recibir tu dinero» cada una) cuando se registra «Ya volvió» o «No volvió» en «Paquete por volver» (`registrar_regreso_paquete`; «No volvió» sigue el camino del paquete perdido, 7.3); hasta entonces el dinero sigue en la bolsa del pedido y «Cancelaste tu compra» lleva `reembolso_al_volver` (`_cancelacion_clienta` y `_cancelar_renglones_preventa`). La fecha del aviso de la clienta no puede ser anterior a la compra: `AVISO_ANTERIOR_AL_PEDIDO` en `cancelar_solo_preventa_panel` y en `cancelar_por_clienta_panel` (0036, redefinida). Sin piezas de existencia vivas, `cancelar_solo_preventa_panel` responde `SIN_EXISTENCIA_VIVA` (lo que corresponde es cancelar todo el pedido) en vez de cancelar todo anotándolo como «solo la preventa». «Avísame» no se duplica: `_avisame_encolar` (0039, redefinida) toma un candado por suscripción (`pg_advisory_xact_lock`) antes de revisar si ya hay un aviso vivo, los tres disparos encolan en orden de id y el barrido de `disparar_avisos` se salta la suscripción que otra transacción está encolando (la toma en la siguiente pasada); la incidencia `BARRIDO_AVISAME` no se repite si ya hay una igual en la última hora. `dar_plazo_nuevo_preventa` con `devuelto` dice por qué (`motivo`: `sin_pieza`, `saldo_registrado`, `recibido_devuelto` o `sin_reversa`; `sin_pieza` solo si se revisó el inventario) y el panel lo dice. `_mi_pedido_compensaciones` lleva `medio_devolucion`: la bonificación entregada en efectivo se lee «Te entregamos tu bonificación de $… el …».
- **Detalles de la revisión de B6 (B7 T0).** El barrido de «Avísame» de `disparar_avisos` toma a lo más 200 suscripciones por corrida, en orden de id (las que otra transacción tiene tomadas no cuentan): cada una guarda su candado consultivo hasta el fin de la transacción y, con miles a la vez (el rezago al encender), agotaría la memoria de candados y el barrido fallaría en cada corrida. Las demás salen en las corridas siguientes, cada 5 minutos (200 cada 5 minutos). `_disparar_avisame_preventa` (0039, redefinida) recorre las suscripciones en orden de id, como los otros tres disparos y el barrido.
- **Dinero y lo que ve la clienta (B7-bis T1).** Al cancelar renglones de preventa (`_cancelar_renglones_preventa`), los puntos que le tocan se miden con la misma condición que `puntos_segun_estado_pedido` (0036 E7b): con el pedido fuera de pagado a entregado o con un pago pendiente con monto, solo cuentan los renglones vivos pagados completos. Tras la reversa de la pena, el pedido vuelve a esperar el saldo con los puntos que ganó al vencer, y cancelar la preventa pagada completa ya no le deja puntos de la que sigue sin liquidar. Cuando la dueña registra por WhatsApp que una invitada eligió saldo a favor (`_aplicar_eleccion`, compensación en `credito_pendiente_cuenta`), sale el correo «Tienes saldo a favor» con cómo reclamarlo; antes no salía ninguno. «Mi pedido» recibe la compensación de la devolución (`_mi_pedido_cancelacion`, `compensacion_id`) y «Tu devolución» dice si el dinero ya va como saldo a favor o ya se transfirió, en vez de «Tu reembolso está en proceso». «Ventas por mes» de Reportes (`ventas_por_mes`, redefinida desde la 0042) descuenta el cupón y cuenta solo los pedidos vendidos (pagado a entregado), por pedido y tipo, redondeado al centavo: suma lo mismo que «Productos» de «Ventas e ingresos».
- **Lo que corrigió B7-ter (T1; T&C 6.9).**
  - **La regla de la pena ya no depende del aviso.** `_revertir_pena_preventa` y `dar_plazo_nuevo_preventa` leen la regla aplicada de `_regla_vencida_aplicada` (0047), no del aviso del vencimiento, que `mantenimiento_diario` borra a los 180 días. Sin el aviso, «Dar plazo nuevo y avisarle» respondía `SIN_PENA` y adjuntar el saldo no quitaba la pena.
  - **El saldo de una preventa vencida en un mixto que sigue vivo.** Si lo de existencia ya salió o se está preparando, la preventa no vuelve. Antes el pago del saldo se reabría como tardío solo con el pedido cancelado: con el pedido vivo, lo que la clienta sí transfirió no se podía registrar ni devolver. Ahora se reabre también con el pedido vivo, y en «Comprobantes» «Registrar el pago y compensar» (`aprobar_revision`) registra el pago sin cancelar el pedido y crea una compensación con lo transferido. Si la transferencia entró a más tardar el último día de la gracia, no hay pena: la compensación (`no_liquidado`) suma también lo adelantado por la preventa que se retuvo, el correo lleva `sin_pena` y la bitácora del pago dice `SIN_PENA_PREVENTA` («el saldo se transfirió a tiempo»). Si entró después, la pena se queda y la compensación es `pago_tardio`, solo por lo transferido. «✓ Aprobar» (surtir) responde `PEDIDO_ESTADO_NO_VALIDABLE`: no hay preventa que surtir.
  - **La fecha de la constancia no puede ser anterior a la compra.** `cancelar_pedido_panel` responde `FECHA_ANTERIOR_AL_PEDIDO` si la fecha de la constancia es de antes del día de la compra (hora del Centro).
  - **Revisión de T1: la preventa caída se mide por el saldo.** Un mixto vivo cuenta como «con la preventa caída» (`_preventa_caida`, 0047) si el vencimiento canceló alguna preventa por no liquidarse y ya no queda ninguna con saldo por pagar, aunque otra preventa ya pagada al 100 % siga viva. Así lo leen `aprobar_revision`, `_comprobantes_antes_insertar` (0047) y el panel. La fecha límite para no aplicar la pena (fin de la gracia) sale del vencimiento original (`_limite_saldo_vencido`, 0047), aunque después se haya movido el plazo del pago, en `_revertir_pena_preventa` y en «Registrar el pago y compensar». Y «Dar plazo nuevo y avisarle» (`dar_plazo_nuevo_preventa`) en un mixto vivo con la preventa caída quita la pena como en un pedido cancelado: devuelve lo adelantado y vuelve a cerrar el saldo como `mixto_vencido`.
  - **Revisión 2 de T1: el recordatorio que no salió también va a «Hoy».** Cuando `liberar_reservas_vencidas` (0048) le recorre el plazo a un pago por transferencia porque su recordatorio no salió (`RECORDATORIO_NO_ENTREGADO`), la cola «avisos_sin_entregar» de `tareas_hoy` lo cuenta igual que el aviso de liquidación de una preventa (`AVISO_NO_ENTREGADO`): en rojo, 14 días, solo la administradora, para que busque a la clienta por WhatsApp. Por eso cambia el md5 de `tareas_hoy` en la 3. La 0049 se aplicó dos veces sobre la pila y encima la 0050 dos veces.

**Funciones.** Redefine 23, cada una copiada completa desde su definición vigente: `descartar_oferta_retraso`, `_revertir_pena_preventa`, `_bolsa_caida`, `_cancelacion_clienta`, `disparar_avisos`, `cancelar_por_clienta_panel` y `enviar_existencia_mixto` (0036), `_avisame_por_inventario`, `_avisame_encolar` y `_disparar_avisame_preventa` (0039; la 0040 solo crea un stub de esta si no existe), `tareas_hoy` y `ventas_por_mes` (0042), y `_compensar_recibido`, `_vencer_preventa`, `_cancelar_renglones_preventa`, `_render_aviso_pedido`, `aprobar_revision`, `_aplicar_eleccion`, `cancelar_pedido_panel`, `_mi_pedido_compensaciones`, `_mi_pedido_cancelacion`, `registrar_regreso_paquete` y `paquetes_por_volver` (0048). Por eso, después de la 0049, la huella 3 de la §0048 ve esas 11 con «otra definición». Crea 5: `dar_plazo_nuevo_preventa` y `cancelar_solo_preventa_panel` (el panel) y las 3 funciones de los triggers nuevos, que nadie de fuera ejecuta. `trg_inventario_avisame` se vuelve a crear igual. Los permisos de las redefinidas no cambian. `cambiar_fecha_estimada` (0040) y `_premisa_aviso_pedido` (0047, que ya deja pasar el aviso del plazo nuevo) **no** se redefinen. `version_esquema()` sigue en 36.

**Los dos órdenes.**

- Con el código nuevo y el SQL viejo, fallan «Dar plazo nuevo y avisarle» y «Cancelar solo la preventa (la clienta lo pidió)» (piden funciones que todavía no existen) y «Mi pedido» no dice «Te devolvimos $… el …» ni «Te enviamos tu bonificación de $… el …». «Tu devolución» sigue diciendo «Tu reembolso está en proceso» con el saldo a favor ya dado y «Ventas por mes» no cuadra con «Productos» (sin el cupón). Con un campo de fecha u hora vacío («Cuándo avisó», «Cuándo lo pidió», la fecha del mensaje o de la transferencia), el panel manda nulo y la base de antes no lo llena: responde `AVISO_FUTURO` o «Falta la constancia». El editor ya bloquea la fecha por su cuenta. Por eso el SQL va primero.
- Con el SQL nuevo y el código viejo, «Sí viene, con fecha» del panel responde `MOTIVO_INVALIDO` y el editor viejo, al guardar la fecha de una preventa con pedidos por llegar, recibe `FECHA_CON_PEDIDOS` sin su mensaje; «Registrar el pago y compensar» del saldo con lo de existencia fuera responde `PEDIDO_ESTADO_NO_VALIDABLE` (el código viejo lo ofrecía para cancelar solo la preventa). Sin clientas y con la tienda apagada es aceptable; el PR se fusiona al final de la cadena.

**Datos.** No hay datos que migrar. Los «Avísame» pendientes de productos inactivos salen cuando la dueña reactive el producto o la variante (`trg_productos_avisame`, `trg_variantes_avisame`); con la tienda apagada quedan descartados (`inactivo`).

### Previas (solo lectura)

**a) Lo que la 0049 necesita.** Esperado: **ninguna fila**. Cada fila dice qué falta; si sale alguna, **detente**: falta una migración anterior.

```sql
select falta from (
  select f as falta from unnest(array[
    'public.descartar_oferta_retraso(uuid,text,text)', 'public._revertir_pena_preventa(uuid,date)',
    'public._bolsa_caida(uuid)', 'public._avisame_por_inventario()', 'public.tareas_hoy()',
    'public._compensar_recibido(uuid,uuid,text,boolean)', 'public._vencer_preventa(uuid,uuid)',
    'public._cancelar_renglones_preventa(uuid,uuid[],text,text)', 'public._render_aviso_pedido(public.avisos)',
    'public.aprobar_revision(uuid,uuid[],numeric,text,text,date)',
    'public._aplicar_eleccion(uuid,text,text,text,text,text,timestamptz)',
    'public.cancelar_pedido_panel(uuid,text,text,jsonb,text)', 'public._mi_pedido_compensaciones(uuid,boolean)',
    'public.cambiar_fecha_estimada(uuid,date,text)', 'public._avisame_encolar(uuid)',
    'public._avisame_comprable(public.avisame)', 'public._disparar_avisame_preventa(uuid)',
    'public._premisa_aviso_pedido(public.avisos)', 'public._fin_de_dia(timestamptz)',
    'public.registrar_bonificacion_pedido(uuid,text,numeric,timestamptz,text,uuid[])',
    'public._cancelacion_clienta(uuid,timestamptz,uuid[],jsonb)', 'public._mi_pedido_cancelacion(uuid)',
    'public.registrar_regreso_paquete(uuid,boolean,text)', 'public.paquetes_por_volver()',
    'public._cancelacion_clienta_parcial(uuid,uuid[])', 'public._cancelacion_ya_hecha(uuid,uuid[])',
    'public.disparar_avisos()',
    'public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])',
    'public.enviar_existencia_mixto(uuid,text,timestamptz,text)',
    'public.ventas_por_mes(integer)', 'public._regla_vencida_aplicada(uuid)',
    'public._preventa_caida(uuid)', 'public._limite_saldo_vencido(uuid)'
  ]) as f where to_regprocedure(f) is null
  union all
  select 'version_esquema() >= 36' where public.version_esquema() < 36
) x order by 1;
```

**b) Todavía no se aplicó.** Esperado: `true | true | false | 0048 | 20261003004736`.

```sql
select to_regprocedure('public.dar_plazo_nuevo_preventa(uuid,text,text)') is null as sin_plazo_nuevo,
       not exists (select 1 from pg_trigger
                    where tgrelid = 'public.productos'::regclass and tgname = 'trg_productos_avisame')
         as sin_avisame_reactivar,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida,
       (select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}$') as ultima,
       (select max(version) from supabase_migrations.schema_migrations where version !~ '^\d{4}$') as ultima_larga;
```

Regla «max de 4 dígitos | max de las largas», como en la previa b de la §0045: si `ultima_larga` no es `20261003004736`, **detente** y avisa.

- Si sale `false | false | false | 0049 | 20261003004736`, la 0049 ya está aplicada: pasa a la verificación.
- Si `tienda_encendida` sale en `true`, **detente**: la cadena se aplica con la tienda apagada (Etapa A).

**c) Las funciones que la 0049 redefine, como las dejó la cadena.** El md5 **normalizado** (sin espacios, tabuladores ni saltos de línea) del cuerpo de cada una es el de su definición de antes (0036, 0039, 0042 y 0048). Normalizado, para que no estorbe la deriva de formato que tienen algunas funciones en producción. Esperado: **ninguna fila**. Si sale alguna con `otra definición`, alguien cambió esa función en producción: **detente** y avisa. Con la 0049 ya aplicada salen las 23.

```sql
with esperadas(firma, md5) as (values
  ('public._aplicar_eleccion(uuid,text,text,text,text,text,timestamptz)', '3847b846b8970b558b20756443e58cac'),
  ('public._avisame_encolar(uuid)', '288938a9b01a1e67b397a0b6009ecd7a'),
  ('public._avisame_por_inventario()', 'bfc1194634b482e08a8120ecb7825d5b'),
  ('public._bolsa_caida(uuid)', '0d4aceaaf4e20defcc898ba0d296a5f8'),
  ('public._cancelacion_clienta(uuid,timestamptz,uuid[],jsonb)', '0a9689c4785b4910c56c87db0650e135'),
  ('public._cancelar_renglones_preventa(uuid,uuid[],text,text)', '42d63b1ac6e3c6c63fc5bc734c7f374a'),
  ('public._compensar_recibido(uuid,uuid,text,boolean)', '52f966862a4a129a83b54e474d6e2e0e'),
  ('public._disparar_avisame_preventa(uuid)', '509fd315fa34345f36577692d2ef5a41'),
  ('public._mi_pedido_cancelacion(uuid)', '094d3654002ac42f7c164e868b9683f3'),
  ('public._mi_pedido_compensaciones(uuid,boolean)', 'dc67561e78278d49deb75957d50b54be'),
  ('public._render_aviso_pedido(public.avisos)', '917e63a0bfecfb4d1ba781a5732b59b9'),
  ('public._revertir_pena_preventa(uuid,date)', 'fcf20b37bfcc87c930754300664c3898'),
  ('public._vencer_preventa(uuid,uuid)', '45919e6871b6b3996a5b308af17df3b4'),
  ('public.aprobar_revision(uuid,uuid[],numeric,text,text,date)', '0fd4f173593c6845bfc58aa1017fdbd2'),
  ('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)', '7000734283b72bec3e148241912c8fc1'),
  ('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])', 'ede26e3ecd681106549385f5dc11b61f'),
  ('public.descartar_oferta_retraso(uuid,text,text)', '7a836cef28207fc114fa40ca58a2cee4'),
  ('public.disparar_avisos()', 'bcad9211186fb653320850743271fa29'),
  ('public.enviar_existencia_mixto(uuid,text,timestamptz,text)', 'ac874c0d37d7537ad0a4ed03f992ba51'),
  ('public.paquetes_por_volver()', '995b1749d385dfd0700daa790aa03aba'),
  ('public.registrar_regreso_paquete(uuid,boolean,text)', '404a09ffb230e2d0bb47158729e460f2'),
  ('public.tareas_hoy()', '81c9a0b536836d2b4023f7db10d1a34e'),
  ('public.ventas_por_mes(integer)', '815d6cd926cc60b3dfb8b9ac5a0fb736')
)
select e.firma, case when p.oid is null then 'falta' else 'otra definición' end as problema
  from esperadas e
  left join pg_proc p on p.oid = to_regprocedure(e.firma)
 where p.oid is null or md5(regexp_replace(p.prosrc, '[ \t\n\r]+', '', 'g')) <> e.md5
 order by 1;
```

**d) Lo que la 0049 cambia de sentido.** Esperado: `CHECK ((descarte_motivo = ANY (ARRAY['ya_llego'::text, 'si_viene_con_fecha'::text]))) | 0 | <informativo>`.

- `descarte_check`: el CHECK de la 0036 con su nombre. Si sale vacío o con otro texto, **detente**: la 0049 lo cambia por su nombre.
- `si_viene_con_fecha`: si no es 0, la 0049 deja el CHECK nuevo `NOT VALID` (esas filas viejas siguen siendo válidas); anótalo.
- `preventas_por_llegar` (informativa): productos en preventa con pedidos por llegar. Desde la 0049 su fecha solo se mueve con «Cambiar fecha y avisar».

```sql
select (select pg_get_constraintdef(oid) from pg_constraint
         where conrelid = 'public.compensaciones'::regclass
           and conname = 'compensaciones_descarte_motivo_check') as descarte_check,
       (select count(*) from public.compensaciones where descarte_motivo = 'si_viene_con_fecha') as si_viene_con_fecha,
       (select count(distinct v.producto_id)
          from public.pedido_items i
          join public.variantes v on v.id = i.variante_id
          join public.pedidos pe on pe.id = i.pedido_id
         where i.es_preventa and i.cancelado_en is null and i.llegada_registrada_en is null
           and pe.estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo')) as preventas_por_llegar;
```

### Aplicar

Lo hace `antes-de-encender.sh`: respaldo del día, previas y `psql --single-transaction -v ON_ERROR_STOP=1` sobre la copia fijada de la 0049. Registra la versión `0049` en `supabase_migrations.schema_migrations` y termina con la verificación. La migración es re-ejecutable: si se corre dos veces, el resultado es el mismo. Espera hasta 5 segundos por cada candado (toca `productos`, `variantes`, `inventario` y `compensaciones`); si el proceso de cada hora (al minuto :00) o los recordatorios (al minuto :15) tienen tomada una fila, la migración se cae sin dejar nada a medias y se vuelve a correr. `GUARDA_0049` o «Falta la 0048»: falta una migración anterior; **detente**.

### Verificación (solo lectura)

**1. Los objetos nuevos.** Los 3 triggers nuevos, el de inventario que se vuelve a crear y el CHECK nuevo, validado. Esperado: **ninguna fila**; cada fila dice qué falta. Si la previa d contó filas `si_viene_con_fecha`, la fila del CHECK sale porque quedó `NOT VALID`: no es un problema.

```sql
select falta from (
  select 'trigger ' || t as falta
    from unnest(array['trg_productos_fecha_con_pedidos', 'trg_productos_avisame',
                      'trg_variantes_avisame', 'trg_inventario_avisame']) as t
   where not exists (select 1 from pg_trigger where tgname = t and not tgisinternal)
  union all
  select 'CHECK compensaciones_descarte_motivo_check = ''ya_llego'', validado'
   where not exists (select 1 from pg_constraint
                      where conrelid = 'public.compensaciones'::regclass
                        and conname = 'compensaciones_descarte_motivo_check'
                        and pg_get_constraintdef(oid) = 'CHECK ((descarte_motivo = ''ya_llego''::text))'
                        and convalidated)
) x order by 1;
```

**2. Permisos de las funciones.** Las nuevas y las redefinidas. Nadie de fuera (`anon`) ejecuta ninguna. El panel (`authenticated`) ejecuta las 11 que llama (cada una revisa adentro el rol del personal) y el servidor (`service_role`), esas mismas. Las internas, las de los triggers y la del cron de avisos (`disparar_avisos`, la corre pg_cron como `postgres`) no las ejecuta nadie. Esperado: **ninguna fila**. Cada fila dice qué permiso sobra o falta.

```sql
with esperadas(firma, panel, servidor) as (values
  ('public._aplicar_eleccion(uuid,text,text,text,text,text,timestamptz)', false, false),
  ('public._avisame_encolar(uuid)', false, false),
  ('public._avisame_por_inventario()', false, false),
  ('public._avisame_por_producto()', false, false),
  ('public._avisame_por_variante()', false, false),
  ('public._bolsa_caida(uuid)', false, false),
  ('public._cancelacion_clienta(uuid,timestamptz,uuid[],jsonb)', false, false),
  ('public._cancelar_renglones_preventa(uuid,uuid[],text,text)', false, false),
  ('public._compensar_recibido(uuid,uuid,text,boolean)', false, false),
  ('public._disparar_avisame_preventa(uuid)', false, false),
  ('public._mi_pedido_cancelacion(uuid)', false, false),
  ('public._mi_pedido_compensaciones(uuid,boolean)', false, false),
  ('public._productos_fecha_con_pedidos()', false, false),
  ('public._render_aviso_pedido(public.avisos)', false, false),
  ('public._revertir_pena_preventa(uuid,date)', false, false),
  ('public._vencer_preventa(uuid,uuid)', false, false),
  ('public.aprobar_revision(uuid,uuid[],numeric,text,text,date)', true, true),
  ('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)', true, true),
  ('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])', true, true),
  ('public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)', true, true),
  ('public.dar_plazo_nuevo_preventa(uuid,text,text)', true, true),
  ('public.descartar_oferta_retraso(uuid,text,text)', true, true),
  ('public.disparar_avisos()', false, false),
  ('public.enviar_existencia_mixto(uuid,text,timestamptz,text)', true, true),
  ('public.paquetes_por_volver()', true, true),
  ('public.registrar_regreso_paquete(uuid,boolean,text)', true, true),
  ('public.tareas_hoy()', true, true),
  ('public.ventas_por_mes(integer)', true, true)
)
select e.firma, x.problema
  from esperadas e
  cross join lateral (select to_regprocedure(e.firma) as oid) p
  cross join lateral (values
    (case when p.oid is null then 'falta' end),
    (case when has_function_privilege('anon', p.oid, 'execute') then 'anon la ejecuta' end),
    (case when has_function_privilege('authenticated', p.oid, 'execute') <> e.panel
          then case when e.panel then 'authenticated ya no la ejecuta' else 'authenticated la ejecuta' end end),
    (case when has_function_privilege('service_role', p.oid, 'execute') <> e.servidor
          then case when e.servidor then 'service_role ya no la ejecuta' else 'service_role la ejecuta' end end)
  ) as x(problema)
 where x.problema is not null
 order by 1, 2;
```

**3. Huella por función.** El md5 del cuerpo de cada función, el mismo que da el archivo de la 0049, y sus atributos (como en la §0045). Vale justo después de la 0049: una migración posterior que redefina alguna de estas funciones lo dice en su sección. Esperado: **ninguna fila**.

```sql
with esperadas(firma, md5, atributos) as (values
  ('public._aplicar_eleccion(uuid,text,text,text,text,text,timestamptz)', 'b5b8d98305a08b9156960536bee54ccd', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_comp_id uuid, p_opcion text, p_clabe text, p_titular text, p_banco text, p_elegido_por text, p_disponible_desde timestamp with time zone'),
  ('public._avisame_encolar(uuid)', '330d162a7a59e14d6a4435d8151d358f', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=bigint argumentos=p_avisame_id uuid'),
  ('public._avisame_por_inventario()', '972fb6fcc8bf9a0de3515f12694dced7', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=trigger argumentos='),
  ('public._avisame_por_producto()', 'ec153f4869f5f0fb91c0bd40e6097bfc', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=trigger argumentos='),
  ('public._avisame_por_variante()', '3b595eda6e6ac07ebefb1d4aadf77480', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=trigger argumentos='),
  ('public._bolsa_caida(uuid)', '64fd559a6467ed18acd144f64760b461', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=TABLE(r numeric, bp numeric, bs numeric, ks numeric, rs numeric) argumentos=p_pedido_id uuid'),
  ('public._cancelacion_clienta(uuid,timestamptz,uuid[],jsonb)', 'fd5f77f442aa4ae147711381695b1f3c', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_avisado_en timestamp with time zone, p_item_ids uuid[], p_constancia jsonb'),
  ('public._cancelar_renglones_preventa(uuid,uuid[],text,text)', '96cbf92a92c8f4530e5cbc9711629bd7', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_item_ids uuid[], p_causa text, p_motivo text'),
  ('public._compensar_recibido(uuid,uuid,text,boolean)', 'ac87be0de4531fbe9dafe331ae2e2821', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=uuid argumentos=p_pedido_id uuid, p_pago_id uuid, p_nota text, p_avisar boolean'),
  ('public._disparar_avisame_preventa(uuid)', '09dbf92f218eb6be358b3ea2f6996036', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=integer argumentos=p_producto_id uuid'),
  ('public._mi_pedido_cancelacion(uuid)', 'ee2d73ffde9ca49209db7113059d9dc8', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid'),
  ('public._mi_pedido_compensaciones(uuid,boolean)', 'ef38a1f55ee55f1d3775e4cf86beacbc', 'definer stable search_path="" lenguaje=sql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_por_sesion boolean'),
  ('public._productos_fecha_con_pedidos()', '28bed0d7f3d131746308d22ad32aa735', 'invoker volatile search_path="" lenguaje=plpgsql strict=false devuelve=trigger argumentos='),
  ('public._render_aviso_pedido(public.avisos)', '84f2029a1bafccd6b23a448874c9b094', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_aviso avisos'),
  ('public._revertir_pena_preventa(uuid,date)', '89cc1f6451a718eb5bf28790817f07f1', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pago_id uuid, p_fecha_transferencia date'),
  ('public._vencer_preventa(uuid,uuid)', '4a4acb41bcd3a2fd876458f44f66a24f', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=text argumentos=p_pedido_id uuid, p_pago_id uuid'),
  ('public.aprobar_revision(uuid,uuid[],numeric,text,text,date)', '368fb1808967703aa369fe7319743c64', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pago_id uuid, p_comprobante_ids uuid[], p_monto_recibido numeric, p_referencia text, p_modo text DEFAULT ''surtir''::text, p_fecha_transferencia date DEFAULT NULL::date'),
  ('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)', 'baf429901d27ce3b5f27eac218d706f9', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_motivo text, p_destino text DEFAULT ''ofrecer_eleccion''::text, p_constancia jsonb DEFAULT NULL::jsonb, p_nota_interna text DEFAULT NULL::text'),
  ('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])', 'cbefb689d9f067ba25fc30765ca144c5', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_origen text, p_avisado_en timestamp with time zone, p_telefono_coincide boolean, p_nota text, p_item_ids uuid[] DEFAULT NULL::uuid[]'),
  ('public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)', '2948e30383f62915bf4b82fbd408b658', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_origen text, p_avisado_en timestamp with time zone, p_telefono_coincide boolean, p_nota text, p_monto_recibido numeric DEFAULT NULL::numeric, p_referencia text DEFAULT NULL::text, p_fecha_transferencia date DEFAULT NULL::date'),
  ('public.dar_plazo_nuevo_preventa(uuid,text,text)', '33c1dc387647483d3289e422dd2da3b6', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_causa text, p_nota text'),
  ('public.descartar_oferta_retraso(uuid,text,text)', '618e21efb8abd863c859632efbb4691d', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_id uuid, p_motivo text, p_nota text'),
  ('public.disparar_avisos()', '625eb40d73c709fdf05c735c199874d9', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=bigint argumentos='),
  ('public.enviar_existencia_mixto(uuid,text,timestamptz,text)', 'cb0a42208a0d8b71820e4a419511c673', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_origen text, p_avisado_en timestamp with time zone, p_nota text'),
  ('public.paquetes_por_volver()', '23b35aed25c95f0811be7681c6daf5ef', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=TABLE(pedido_id uuid, numero text, cancelado_en timestamp with time zone, regreso_pendiente_desde timestamp with time zone, guia text, piezas integer) argumentos='),
  ('public.registrar_regreso_paquete(uuid,boolean,text)', '1273deeead5ff54fbf4a2041d2aff37d', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_volvio boolean, p_nota text'),
  ('public.tareas_hoy()', '2a7c51ce84a3b989343b0b94195b5a1c', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos='),
  ('public.ventas_por_mes(integer)', '017fe8c59e991f8825d7e180236516bf', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_meses integer DEFAULT 12')
), reales as (
  select e.*, p.oid, md5(p.prosrc) as md5_real,
         concat_ws(' ', case when p.prosecdef then 'definer' else 'invoker' end,
                   case p.provolatile when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                   array_to_string(p.proconfig, ' '),
                   'lenguaje=' || (select l.lanname from pg_language l where l.oid = p.prolang),
                   'strict=' || p.proisstrict::text,
                   'devuelve=' || pg_get_function_result(p.oid),
                   'argumentos=' || pg_get_function_arguments(p.oid)) as atributos_reales
    from esperadas e
    left join pg_proc p on p.oid = to_regprocedure(e.firma)
)
select firma, case when oid is null then 'falta'
                   when md5_real <> md5 then 'otra definición'
                   else 'otros atributos: ' || atributos_reales end as problema
  from reales
 where oid is null or md5_real <> md5 or atributos_reales <> atributos
 order by 1;
```

**4. Nada se encendió.** Esperado: `36 | false`.

```sql
select public.version_esquema() as version_esquema,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida;
```

**5. Invariantes del dinero (pedido confiable).** Va aquí porque la 0049 cambia lo retenido por la pena (`_bolsa_caida`, `_compensar_recibido`) y la cancelación de la preventa con el saldo en revisión o ya aprobado (B5-bis T14). Corre la copia fijada `.superpowers/prod/0049/verificar/14-invariantes.sql`: el snippet vigente de la rama, como en la §0048. Su I1 (revisión 2 de B7-ter T1) no cuenta como «<estado> con un comprobante en revisión» la ronda del saldo de una preventa que cayó por no liquidarse en un pedido vivo: un renglón de preventa `no_liquidado` y ninguna preventa viva con saldo por pagar, el criterio de `_preventa_caida` escrito en línea. El panel adjunta ese saldo para registrarlo y devolverlo (`aprobar_revision`, «Registrar el pago y compensar») y el pedido se queda en su estado (pagado, en preparación, enviado…), porque `_comprobantes_despues_insertar` solo pasa a `por_validar` desde `pendiente_pago` o `preventa_anticipo`. Cualquier otra ronda en revisión en un pedido que no está en `por_validar` sigue siendo violación. Esperado: **vacío**. En la pila local, sin la limpieza, salen las mismas 2 filas I4 de los pedidos de ejemplo descritas en la §0045.

**6. La tienda web responde.** Después de fusionar y del despliegue de Vercel, `/api/health` está en `ok` (lo revisa el script).

### Etapa B (al encender)

- Los textos nuevos para la clienta van al abogado junto con los demás: el correo del plazo nuevo («Te damos un plazo nuevo para tu preventa»), el de la devolución sin pena («No aplicamos la pena de tu preventa (cláusula 6.9)…»), las líneas de «Mi pedido» del saldo en sus días de gracia y del saldo sin poder subir (ya no promete «no se cancela»), «Te devolvimos $… el …» y el aviso del editor con la fecha bloqueada. De B5-bis T14, en «Mi pedido»: el botón «Cancelar solo mi preventa», «Si cancelas solo tu preventa, te devolvemos lo que pagaste por ella. Tú eliges reembolso o saldo a favor.» y, con un comprobante en revisión, la frase de la 8.2 tal cual («Si ya te enviamos lo de existencia, en línea solo puedes cancelar la preventa; mientras revisamos un comprobante, escríbenos por WhatsApp o correo.»).
- De B5-bis T15: en el correo del plazo nuevo, cuando ya no puede subir comprobantes, «Ya no puedes subir comprobantes desde el sitio: mándanos tu comprobante por WhatsApp antes del {fecha nueva}.»; en «Mi pedido» y en el correo del rechazo del saldo sin poder subir, «Ya no puedes subir comprobantes desde el sitio.» seguido del aviso 4 «Siempre» tal cual (con la regla «saldo a favor», sin la frase del plazo nuevo); y en el editor de productos, «Para activar esta preventa necesita una fecha estimada de llegada futura. Como tiene piezas por llegar, cámbiala primero con «Cambiar fecha y avisar» en Preventas (les avisa por correo) y después actívala.» y «Esta preventa ya no tiene piezas por llegar y su fecha estimada ya pasó: recarga la página para poder cambiar la fecha aquí.» (estos dos son para la dueña).
- De B5-bis T16: en «Mi pedido», cuando se le transfiere una bonificación, «Te enviamos tu bonificación de $X el {fecha}.» (aparte de «Te devolvimos $X el {fecha}.»).
- De B6 T10 (los detalles de la revisión de B5-bis), para la clienta: en «Cancelaste tu compra», cuando canceló solo la preventa con su paquete en camino, «Lo que pagaste por tu preventa y el envío te lo devolvemos cuando el paquete que ya te habíamos enviado regrese a la tienda, o cuando la paquetería nos confirme que no va a regresar. Entonces te escribimos para que elijas reembolso o saldo a favor.»; en «Mi pedido», con su plazo para cancelar ya terminado y lo de existencia enviado, «Tu plazo para cancelar terminó el {fecha}, al acabar tus días de gracia para pagar el saldo (cláusulas 8.1 y 6.9 de los términos). Si tienes dudas, escríbenos por WhatsApp.»; y la bonificación entregada en efectivo, «Te entregamos tu bonificación de $X el {fecha}.». Para la dueña (panel y editor): «La fecha del aviso no puede ser anterior a la compra.» (`AVISO_ANTERIOR_AL_PEDIDO`), «Este pedido ya no tiene piezas de existencia: lo que corresponde es cancelar todo el pedido. Recarga la página para ver la opción.» (`SIN_EXISTENCIA_VIVA`), «Esta preventa está cancelada y todavía tiene piezas por llegar: no se puede activar con su fecha vencida. Termina de cancelarla en Preventas («Cancelar la preventa a todas», después de revisar sus comprobantes) y luego ponle una fecha futura.», el campo «Cuánto llegó del saldo en total (suma todas sus transferencias)» y la confirmación «El reembolso se ofrece cuando registres que el paquete volvió (o que no volvió) en «Paquete por volver»…».
- De B7-bis T1, para la clienta: en el correo «Tienes saldo a favor» de una invitada, «Para usarlo, crea una cuenta o inicia sesión con el correo de este pedido y reclámalo en «Mi pedido».»; en «Mi pedido», «Tu devolución» con «Recibimos tu pieza. Te devolvimos tu dinero como saldo a favor.» o «Recibimos tu pieza. Ya te devolvimos tu dinero.», y la caja «Cancelamos tu preventa» de la §0047, que dice lo mismo que el correo del aviso 4 con sus variantes: con la variante B, «Lo que pagaste ($X) ya está en tu saldo a favor. No caduca.» (y, sin cuenta, «Para usarlo, crea una cuenta o inicia sesión con el correo de este pedido y reclámalo en «Mi pedido».»); con el tope del anticipo mínimo, «Te devolvemos $X que pagaste de más; elige cómo en «Mi pedido».»; con la pena y el envío que ya no se presta, «Te devolvemos $X del envío; elige cómo en «Mi pedido».» (estas dos, solo mientras esa compensación espera su elección); y sin la fecha, «antes de tu fecha límite». El correo de la preventa cancelada por no liquidar nombra y cuenta solo las preventas que se cayeron (§3.6). Para la dueña, en Reportes: el subtítulo ««Total vendido» es lo que sigue vendido de los pedidos pagados, enviados y entregados: productos con el descuento del cupón y envío, ya sin lo devuelto. «Devuelto» es el dinero que se regresó a las clientas por cancelaciones y devoluciones de cualquier pedido, también anticipos de preventas; va aparte y no se suma al total.», las tarjetas «Total vendido» («Productos $… · Envío $… · Reclamaciones −$…»), «Devuelto» («Reembolsos y saldo a favor de cualquier pedido; no se suma al total») y «Ticket promedio» («Total vendido por pedido pagado»), y «No se pudieron cargar las ventas (los productos, los pedidos, los clientes). Recarga la página.».
- **Cuántos «Avísame» saldrán al encender.** Con la tienda apagada el barrido de `disparar_avisos` no corre. Al encender, en menos de 5 minutos (la siguiente corrida de pg_cron) empieza a encolar a quien sigue sin avisar y ya puede comprar: a lo más 200 por corrida (B7 T0), y el resto en las corridas siguientes, cada 5 minutos. Antes de encender, cuenta cuántos son (informativa):

  ```sql
  select count(*) from public.avisame a where a.avisado_en is null and public._avisame_comprable(a);
  ```

- Preguntas para el abogado: si devolver todo lo adelantado basta como «plazo nuevo imposible» cuando la pieza ya no está (D3); y, de la cancelación de solo la preventa de B5-bis T14 (arriba): si con su paquete de vuelta (7.4) también se devuelve el envío original (hoy sí, como al cancelar todo con `paquete_regreso`); si con lo de existencia sin enviar y el anticipo verificado basta con cancelar solo la preventa sin devolver el envío (hoy así); y qué pasa si la clienta avisó a tiempo pero el barrido ya venció el saldo antes de que se registrara (hoy: primero «Dar plazo nuevo y avisarle» o revertir la pena, y luego se cancela).
- El aviso 4 se queda como en el texto legal (D8): ya promete el plazo nuevo y ahora existe el botón para darlo. No hay tope de plazos nuevos por pedido (D4): es decisión de la administradora, con causa y nota.

### Reversa

**Orden:** primero se revierte el código, si ya se fusionó, y después la base. Si solo se revierte la base con el código nuevo publicado, fallan «Dar plazo nuevo y avisarle» y «Cancelar solo la preventa (la clienta lo pidió)», «Mi pedido» deja de decir «Te devolvimos $… el …» y «Tu devolución» vuelve a «Tu reembolso está en proceso», y «Ventas por mes» deja de cuadrar con «Productos».

- La corre el script de la cadena (`antes-de-encender.sh`, modo reversa), de la 0050 hacia atrás. `reversa-0049.sql` no corre si la 0050 sigue aplicada.
- **No corre con dinero que las funciones de antes contarían mal.** Si esta consulta da filas, se arregla hacia adelante (con una migración nueva), no con la reversa. Producción no tiene clientas: se espera vacía.

  **Lo devuelto «sin pena».** Un pedido con renglones cancelados por la pena (`no_liquidado`) y una compensación `no_liquidado` viva que no está ligada a esos renglones: la de «sin pena» de «Dar plazo nuevo y avisarle» (o una de legado). `_bolsa_caida` de la 0036 y `_compensar_recibido` de la 0048 solo restan las ligadas: en una caída posterior volverían a contar ese anticipo como retenido y la clienta perdería lo de existencia y el envío de un mixto.

  ```sql
  select pe.numero, pe.estado, sum(k.monto_de_pago + k.monto_de_saldo) as devuelto
    from public.compensaciones k join public.pedidos pe on pe.id = k.pedido_id
   where k.causa = 'no_liquidado'
     and k.estado not in ('cancelada', 'sin_efecto', 'propuesta')
     and not exists (select 1 from public.compensacion_renglones cr
                       join public.pedido_items x on x.id = cr.pedido_item_id
                      where cr.compensacion_id = k.id and x.cancelacion_causa = 'no_liquidado')
     and exists (select 1 from public.pedido_items i
                  where i.pedido_id = k.pedido_id and i.cancelacion_causa = 'no_liquidado')
   group by pe.numero, pe.estado
   order by 1;
  ```

  **El paquete de la preventa por volver.** Un pedido sin cancelar en «Paquetes por volver»: se canceló solo la preventa con su paquete en camino o de vuelta (B5-bis T14, 7.4). `registrar_regreso_paquete` de la 0048 repondría todo lo que salió, también lo de existencia que se queda con la clienta. Antes de la reversa se registra «Ya volvió» o «No volvió».

  ```sql
  select numero, estado, regreso_pendiente_desde
    from public.pedidos
   where regreso_pendiente_desde is not null and estado <> 'cancelado'
   order by 1;
  ```

- Regresa las 23 funciones redefinidas a su definición de antes, copiada literal, con los mismos permisos: 7 de la 0036 (`descartar_oferta_retraso` vuelve a aceptar «Sí viene, con fecha», `disparar_avisos` deja de barrer «Avísame», `cancelar_por_clienta_panel` vuelve a aceptar un aviso anterior a la compra y, como `enviar_existencia_mixto`, responde `AVISO_FUTURO` con «Cuándo avisó» o «Cuándo lo pidió» vacío), `_avisame_por_inventario`, `_avisame_encolar` (sin el candado por suscripción) y `_disparar_avisame_preventa` (sin el orden por id) de la 0039, `tareas_hoy` y `ventas_por_mes` (con su comentario) de la 0042 y 11 de la 0048.
- Borra `dar_plazo_nuevo_preventa`, `cancelar_solo_preventa_panel` y los 3 triggers nuevos con sus funciones. `trg_inventario_avisame` se queda (es de la 0039, con su función de antes).
- `compensaciones_descarte_motivo_check` vuelve a los dos valores de la 0036: siempre cabe.
- **Lo que la 0049 dejó en los datos se queda**, porque es válido con las funciones de antes: los plazos nuevos dados (`pagos.vence_en`), sus avisos y su bitácora (`PLAZO_NUEVO_PREVENTA`, `SIN_PENA_PREVENTA`, `SALDO_A_TIEMPO_PREVENTA`), las compensaciones «sin pena» ya canceladas o transferidas en pedidos sin renglones de la pena, las incidencias `PREVENTA_PAGADA_SIN_PIEZA`, los pedidos que quedaron «entregado» desde «Ya las recibí» y las compensaciones de una preventa cancelada con el saldo en revisión o ya aprobado (con su constancia y `CANCELAR_SOLO_PREVENTA` en la bitácora).
- Es re-ejecutable.

**Verificación tras la reversa.** Dos consultas.

**i) Lo nuevo ya no está.** Esperado: `true | true | true`.

```sql
select (select bool_and(to_regprocedure(f) is null) from unnest(array[
          'public.dar_plazo_nuevo_preventa(uuid,text,text)', 'public._productos_fecha_con_pedidos()',
          'public._avisame_por_producto()', 'public._avisame_por_variante()',
          'public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)']) as f)
         as sin_funciones_nuevas,
       not exists (select 1 from pg_trigger
                    where tgname in ('trg_productos_fecha_con_pedidos', 'trg_productos_avisame',
                                     'trg_variantes_avisame')) as sin_triggers,
       exists (select 1 from pg_constraint
                where conrelid = 'public.compensaciones'::regclass
                  and conname = 'compensaciones_descarte_motivo_check'
                  and pg_get_constraintdef(oid) like '%si_viene_con_fecha%') as check_de_antes;
```

**ii) Cada función, como antes de la 0049.** Las 23 que la reversa regresa, función por función: el md5 del cuerpo es el de su definición de antes (0036, 0039, 0042 y 0048), el mismo que da `reversa-0049.sql`. Los permisos, como en la 2. Esperado: **ninguna fila**. Cada fila dice qué función no volvió o qué permiso sobra o falta; con la 0049 todavía aplicada, salen las 23 con `otra definición`.

```sql
with esperadas(firma, md5, panel, servidor) as (values
  ('public._aplicar_eleccion(uuid,text,text,text,text,text,timestamptz)', 'df2a4bbf44daf2969a7f95df4c6a9948', false, false),
  ('public._avisame_encolar(uuid)', '928f242fd26352a2d9c05228cf3959ea', false, false),
  ('public._avisame_por_inventario()', 'a2b623523c12ee3c92d17cda0d23e0e0', false, false),
  ('public._bolsa_caida(uuid)', '60e3740fd17c687d7e1ca459721967e6', false, false),
  ('public._cancelacion_clienta(uuid,timestamptz,uuid[],jsonb)', '62d7985e1d3e7511d77aed7a3f16265a', false, false),
  ('public._cancelar_renglones_preventa(uuid,uuid[],text,text)', 'f8c023c9d52d0d117d70f18a3bf417a8', false, false),
  ('public._compensar_recibido(uuid,uuid,text,boolean)', 'b2c1e0f615a297ff0047e4cada5a116e', false, false),
  ('public._disparar_avisame_preventa(uuid)', 'd372dd5da16d187673591baed62fad38', false, false),
  ('public._mi_pedido_cancelacion(uuid)', 'ef20ac920645d8ba589aca40eedbd25c', false, false),
  ('public._mi_pedido_compensaciones(uuid,boolean)', '2e827147b2421b17de3cb6ce932ec532', false, false),
  ('public._render_aviso_pedido(public.avisos)', '711d43efdb58c68929e17d018e5fdc26', false, false),
  ('public._revertir_pena_preventa(uuid,date)', 'e00cfefb780cfe175a135f165aa4c709', false, false),
  ('public._vencer_preventa(uuid,uuid)', '4db8926b85c69e1fad7a3e890378627c', false, false),
  ('public.aprobar_revision(uuid,uuid[],numeric,text,text,date)', '9a1bd4a85651d3db50326dd93c65a162', true, true),
  ('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)', '7440903c71042f676f48838909f4a816', true, true),
  ('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])', 'c8d5bfe8ef62457e072e4744bd2345c8', true, true),
  ('public.descartar_oferta_retraso(uuid,text,text)', 'b4b0d2e27bf68648e4852430d59655cc', true, true),
  ('public.disparar_avisos()', 'ca8830d633b77aac9f0d1ed9e94b7283', false, false),
  ('public.enviar_existencia_mixto(uuid,text,timestamptz,text)', '1bc2f6deb8c49a041ee36263bc8f7f42', true, true),
  ('public.paquetes_por_volver()', '386db12e34809463fa6c609c29bf3bb3', true, true),
  ('public.registrar_regreso_paquete(uuid,boolean,text)', '238ff66165dbc63cb2116167c119fc78', true, true),
  ('public.tareas_hoy()', '439ebb2f57a5ed7bdbb8a9127c6db9ef', true, true),
  ('public.ventas_por_mes(integer)', '709ec660775b8f98a8fc53682ed4e4ac', true, true)
)
select e.firma, x.problema
  from esperadas e
  left join pg_proc p on p.oid = to_regprocedure(e.firma)
  cross join lateral (values
    (case when p.oid is null then 'falta' end),
    (case when md5(p.prosrc) <> e.md5 then 'otra definición' end),
    (case when has_function_privilege('anon', p.oid, 'execute') then 'anon la ejecuta' end),
    (case when has_function_privilege('authenticated', p.oid, 'execute') <> e.panel
          then case when e.panel then 'authenticated ya no la ejecuta' else 'authenticated la ejecuta' end end),
    (case when has_function_privilege('service_role', p.oid, 'execute') <> e.servidor
          then case when e.servidor then 'service_role ya no la ejecuta' else 'service_role la ejecuta' end end)
  ) as x(problema)
 where x.problema is not null
 order by 1, 2;
```

### Ensayo en local

Pila local desde cero con `supabase db reset` (0001 a 0049), con `pg_net`. Al cerrar B5 (19-12-2026):

- Con la huella de todo el esquema `public` (las 264 funciones con su cuerpo, permisos y configuración, las columnas, las restricciones, los índices, los triggers, las políticas, los buckets y las claves de configuración): la 0049 dos veces más con `psql -v ON_ERROR_STOP=1` dio la misma que el `db reset`; la reversa dos veces, la misma entre sí (260 funciones, 41 triggers y el CHECK de la 0036); y la 0049 otras dos veces encima, otra vez la del `db reset`.
- Con la reversa aplicada pasaron las versiones de antes de B5 (las de `07c3512`) de `preventa-retraso`, `preventa-revertir-pena` y `avisame` (28, 1 saltada), y las de hoy fallan donde prueban lo de la 0049 (8).
- `tests/integracion/reversa-0049.test.ts` prueba, en una transacción que se deshace, que:
  - la definición vigente de cada función antes de la 0049 es la que copia la reversa, literal (0036, 0039, 0042 y 0048), y la 0049 no define ninguna otra;
  - con la huella (md5 de `pg_get_functiondef` y permisos de las funciones, los triggers y el CHECK): la reversa da H0, otra vez H0, la 0049 da H1, otra vez H1 y la reversa vuelve a H0; tras la reversa cada función tiene el cuerpo exacto de su definición de antes con los mismos permisos, `security definer` y `search_path`;
  - tras la reversa el CHECK de la 0036 acepta otra vez «Sí viene, con fecha», y la 0049 aplica encima de esa fila (deja el CHECK nuevo `NOT VALID`);
  - la reversa no corre con la 0050 aplicada ni con lo devuelto «sin pena»; ligada a los renglones de la pena, cancelada o sin renglones de la pena en el pedido, no la detiene.
- `tests/integracion/runbook-0049.test.ts` corre en esa pila las previas a, b, c y d, la verificación 1 a 4, la consulta de lo que detiene la reversa y la verificación tras la reversa (i y ii) tal como están escritas aquí. Dan lo esperado; la previa b da `false | false | false | 0049`, porque la 0049 ya estaba aplicada. Además, la prueba revisa que:
  - la previa a ve lo que falta, la b da `0048` si la última registrada es la 0048, como en producción antes de aplicar, y la d cuenta una preventa con un pedido por llegar;
  - los md5 normalizados de la c son los de la definición de antes; con la 0049 salen las 20, tras la reversa ninguna, y un cambio solo de formato no la mueve;
  - la 1 ve un trigger que falta y el CHECK sin validar; la 2 y la ii, un permiso de más o de menos; la 3, una función con otra definición;
  - los md5 de la 3 son los del archivo de la 0049, y los de la ii, los de la definición de antes;
  - la consulta de lo que detiene la reversa lista el pedido con lo devuelto «sin pena», y la del paquete por volver, el pedido sin cancelar.
- Las pruebas de las reversas de la 0048 a la 0045 corren antes `reversa-0049.sql` en su transacción (`sin0049`), después de cancelar lo devuelto «sin pena» y de borrar la marca del paquete por volver de los pedidos sin cancelar, que la detendrían (`sinDatosDe0049`, `tests/helpers/reversas.ts`).
- B5-bis T14 (19-12-2026): la 0049 con la cancelación de solo la preventa se aplicó dos veces con `psql -v ON_ERROR_STOP=1` sobre la pila; `reversa-0049.test.ts` (que además prueba que la reversa no corre con el paquete de la preventa por volver en un pedido sin cancelar) y `runbook-0049.test.ts` pasan con las 17 redefinidas y las 5 nuevas. El `db reset` desde cero queda para el cierre de B5-bis.
- Revisión de T14 (19-12-2026): la 0049 con los puntos de la preventa cancelada, la guía del paquete que regresa, la marca del 7.4 y `SALDO_INCOMPLETO_SOLO_PREVENTA` se aplicó dos veces con `psql -v ON_ERROR_STOP=1`; las huellas de la 3 de `_cancelacion_clienta`, `_cancelar_renglones_preventa`, `cancelar_solo_preventa_panel` y `paquetes_por_volver` son las del archivo nuevo. La reversa no cambia (restaura las mismas definiciones de antes).
- B5-bis T15 (19-12-2026): la 0049 con el inventario al revertir la pena, `sin_subida` en el aviso del plazo nuevo y el barrido de «Avísame» en `disparar_avisos` se aplicó dos veces con `psql -v ON_ERROR_STOP=1`; las huellas de la 3 de `_revertir_pena_preventa`, `dar_plazo_nuevo_preventa` y `disparar_avisos` son las del archivo nuevo, y la reversa regresa también `disparar_avisos` a la de la 0036 (las 18 redefinidas).
- B5-bis T16 y T17 no cambiaron la 0049 ni la reversa (textos de la tienda web y pruebas).
- Cierre de B5-bis (19-12-2026): pila local otra vez desde cero con `supabase db reset` (0001 a 0049), con `pg_net`. Con la misma huella de todo el esquema `public`:
  - la 0049 dos veces más con `psql -v ON_ERROR_STOP=1` dio la misma que el `db reset` (265 funciones y 44 triggers: las 264 del cierre de B5 más `cancelar_solo_preventa_panel`);
  - la reversa dos veces, la misma entre sí (260 funciones, 41 triggers y el CHECK de la 0036), igual a la del cierre de B5 e igual a la de un `supabase db reset --version 0048` desde cero (0001 a 0048): la reversa deja la base como estaba antes de la 0049, también con lo que agregó B5-bis;
  - la 0049 otras dos veces encima, otra vez la del `db reset`.
  - `reversa-0049.test.ts`, `runbook-0049.test.ts` y `guarda-0049.test.ts` pasan con las 18 redefinidas y las 5 nuevas (T14 a T17), junto con las reversas y los runbooks de la 0045 a la 0048.
- B6 T10 (19-12-2026; los detalles de la revisión de B5-bis): la 0049 con el reembolso al volver el paquete, `AVISO_ANTERIOR_AL_PEDIDO`, `SIN_EXISTENCIA_VIVA`, el candado de «Avísame», la incidencia del barrido una vez por hora, el motivo del plazo nuevo y `medio_devolucion` se aplicó dos veces con `psql -v ON_ERROR_STOP=1` sobre la pila. Las huellas de la 3 cambian en `_avisame_por_inventario`, `_avisame_por_producto`, `_avisame_por_variante`, `_cancelacion_clienta`, `_cancelar_renglones_preventa`, `_mi_pedido_compensaciones`, `cancelar_solo_preventa_panel`, `dar_plazo_nuevo_preventa`, `disparar_avisos` y `registrar_regreso_paquete`, y se suman `_avisame_encolar` (0039) y `cancelar_por_clienta_panel` (0036), redefinidas: la reversa las regresa a su definición de antes (las 20 redefinidas) y la c, la 2 y la ii las cuentan. `reversa-0049.test.ts` y `runbook-0049.test.ts` pasan con las 20 redefinidas y las 5 nuevas. El `db reset` desde cero queda para el cierre de B6 (T9).
- Cierre de B6 (20-12-2026): pila otra vez desde cero, con la 0049 de B6 T10. Desde un `supabase db reset --version 0048`, con la huella de todo el esquema: la 0049 dos veces dio la misma; la reversa dos veces, la misma entre sí e igual a la del `db reset` de la 0048; y la 0049 dos veces más, otra vez la de la 0049, que es también la que queda debajo de la 0050 del `db reset` completo (ver la §0050). Con la 0050 en la pila, `reversa-0049.test.ts` y `runbook-0049.test.ts` quitan antes la 0050 con `reversa-0050.sql` (`sin0050`) y pasan con las 20 redefinidas y las 5 nuevas.
- B7 T0 (20-12-2026; los detalles de la revisión de B6): la 0049 con el tope de 200 por corrida del barrido de `disparar_avisos` y `_disparar_avisame_preventa` (0039) en orden de id se aplicó dos veces con `psql -v ON_ERROR_STOP=1` sobre la pila, y la 0050 dos veces encima. Las huellas de la 3 cambian en `disparar_avisos` y se suma `_disparar_avisame_preventa`, redefinida: la reversa la regresa a la de la 0039 (las 21 redefinidas) y la c, la 2 y la ii la cuentan. `reversa-0049.test.ts`, `runbook-0049.test.ts` y `guarda-0049.test.ts` pasan con las 21 redefinidas y las 5 nuevas; la guarda de la 0049 pide también `_disparar_avisame_preventa`. `avisame.test.ts` prueba el tope (205 suscripciones: 200 en la primera corrida, 5 en la siguiente), que el barrido se salta sin esperar la suscripción con el candado tomado y encola las demás en la misma corrida (falla si se quita `pg_try_advisory_xact_lock`) y que, con el primer encolado ya confirmado, el segundo ve el aviso vivo y no duplica.
- B7-bis T1 (20-12-2026; dinero y lo que ve la clienta): la 0049 con los puntos al cancelar renglones (`_cancelar_renglones_preventa`), el correo de la invitada que elige saldo a favor por WhatsApp (`_aplicar_eleccion`), el comentario de `cancelar_pedido_panel`, `compensacion_id` en `_mi_pedido_cancelacion` y `ventas_por_mes` redefinida desde la 0042 se aplicó dos veces con `psql -v ON_ERROR_STOP=1` sobre la pila, y la 0050 dos veces encima. Las huellas de la 3 cambian en esas cinco; la reversa regresa también `ventas_por_mes` a la de la 0042 (las 22 redefinidas) y la a, la c, la 2 y la ii la cuentan. `reversa-0049.test.ts` y `runbook-0049.test.ts` pasan con las 22 redefinidas y las 5 nuevas. `ventas-por-mes.test.ts` prueba, al centavo, un pedido con cupón, uno con un renglón cancelado, uno con preventa y uno con devolución, y que suma lo mismo que «Productos» de Reportes.
- B7-ter T1 (21-12-2026): la 0049 con `_regla_vencida_aplicada` en `_revertir_pena_preventa` y `dar_plazo_nuevo_preventa`, el saldo de una preventa vencida en un mixto vivo (`_revertir_pena_preventa` y `aprobar_revision`) y el límite de la fecha de la constancia (`cancelar_pedido_panel`) se aplicó dos veces con `psql -v ON_ERROR_STOP=1` sobre la pila, y la 0050 dos veces encima. Las huellas de la 3 cambian en esas cuatro; la guarda y la previa a piden también `_regla_vencida_aplicada` (0047). Lo prueban `preventa-revertir-pena.test.ts` (sin el aviso; el mixto con lo de existencia enviado o en preparación, a tiempo y tarde, con las dos reglas), `preventa-plazo-nuevo.test.ts`, `mixto-atrasado.test.ts` (con otra guía, el saldo entra como tardío), `cancelar-panel.test.ts` y `guarda-0049.test.ts`, y de punta a punta `preventa-panel-recorrido.dinero.spec.ts`.
- B7-ter T1, revisión (21-12-2026): la preventa caída por el saldo (`_preventa_caida`) en `aprobar_revision` y `dar_plazo_nuevo_preventa`, y la fecha límite desde el vencimiento original (`_limite_saldo_vencido`) en `_revertir_pena_preventa` y `aprobar_revision`. La 0049 se aplicó dos veces sobre la pila y la 0050 dos veces encima. Las huellas de la 3 cambian en esas tres; la guarda y la previa a piden también las dos internas nuevas de la 0047. Lo prueban `preventa-revertir-pena.test.ts` (rechazar y volver a adjuntar el saldo, otra preventa pagada al 100 %, enviado y pagado, el plazo nuevo después de rechazar y después del tardío, y la fecha anterior a la compra), `guarda-0049.test.ts` y de punta a punta `preventa-panel-recorrido.dinero.spec.ts`.
- B7-quater T1 (22-12-2026; textos que decían algo falso): con la regla «saldo a favor», el saldo de la preventa caída que entró a tiempo se devuelve sin decir «sin pena» (`aprobar_revision`: el correo lleva `saldo_a_tiempo` y `adelantado_en_saldo`, la bitácora `SALDO_A_TIEMPO_PREVENTA` y la nota de la compensación ya no dice «Sin pena»; `SIN_PENA_PREVENTA` y `sin_pena` solo cuando se devuelve lo retenido) y «Mi pedido» lo sabe (`_mi_pedido_compensaciones`, `saldo_a_tiempo`). Lo que la dueña deja vacío en el panel («Cuándo avisó», «Cuándo lo pidió», la fecha del mensaje y la de la transferencia) llega nulo y lo pone la base con su reloj (`now()` y hoy en la tienda): `cancelar_por_clienta_panel`, `cancelar_solo_preventa_panel`, `cancelar_pedido_panel` y `enviar_existencia_mixto`, redefinida desde la 0036 (las 23 redefinidas). La 0049 se aplicó dos veces sobre la pila y la 0050 dos veces encima. Las huellas de la 3 cambian en esas seis y `enviar_existencia_mixto` entra en la a, la c, la 2, la 3 y la ii, en la guarda y en `reversa-0049.sql`. Lo prueban `preventa-revertir-pena.test.ts` (el correo, «Mi pedido» y la bitácora con las dos reglas), `cancelar-panel.test.ts`, `cancelar-por-clienta-panel.test.ts`, `cancelar-solo-preventa-tyc.test.ts` y `mixto-atrasado.test.ts` (el campo vacío), `guarda-0049.test.ts`, `reversa-0049.test.ts` y `runbook-0049.test.ts`.
- La 5 da las 2 filas I4 de los pedidos de ejemplo descritas en la §0045.
- La regresión completa del cierre del bloque quedó en verde (B5 y otra vez al cerrar B5-bis, 19-12-2026): unit, contract, integración, RLS, todos los proyectos de Playwright, la tienda encendida (también en el iPhone), la compilación y el presupuesto de rendimiento. Las cifras están en `saskesita/tests/MATRIZ-DE-PRUEBAS.md` y en el PR.

---

## §0050 · Privacidad: boletín y compuerta del Aviso de privacidad

Archivos: `saskesita/supabase/migrations/0050_privacidad_boletin_encendido.sql` y su reversa, `saskesita/supabase/reversa/reversa-0050.sql`.

### Qué hace

Hace que el boletín y la medición cumplan el Aviso de privacidad de `docs/legal/2026-12-16-textos-legales-para-abogado.md` («Boletín: hasta que te das de baja», cookies y medición solo con permiso) y que la tienda no se encienda con el aviso viejo, que dice que no hay cookies y promete «Backups».

- **Boletín solo desde el servidor, con su baja (E/P-07, inv:faltantes/FX-09/5 y la auditoría «RPC públicas sin rate limit»; §1, B6 T1 a T4).** Cada suscriptora tiene su `suscriptores.baja_token` (uuid único, `default gen_random_uuid()`: al agregar la columna, cada fila existente recibe el suyo). `suscribir_boletin` (0024, redefinida) ya no la llama el anónimo ni la cliente (cualquiera podía apuntar correos ajenos, sin origen ni límite): solo el servidor (`_solo_servidor`), que pone el mismo origen, la regla S21 (sin la tienda encendida no se recogen correos: el pie oculta el formulario), 10 altas por hora por IP y 3 por día por correo; también rechaza correos de más de 254 caracteres. `baja_boletin(token)`, nueva y solo del servidor, borra el correo (D2: borrar, no marcar inactivo) y dice si había algo que borrar; la usa `/boletin/baja/<token>`, que pide confirmar con un botón. En el panel, `/panel/boletin` gana «Descargar la lista» (cada correo con su enlace «Darme de baja», para la herramienta de envío que elija la dueña) y «Dar de baja». Las políticas de `suscriptores` (solo la administradora lee y borra) y los revokes de la tabla son de la 0045 §1b: la 0050 no los toca.
- **Compuerta del Aviso de privacidad (D/H07, E/P-14, D9 y D10; §2, B6 T7).** `pendientes_aviso_privacidad(p_respaldo_con_datos)`, nueva y de solo lectura (`authenticated` y `service_role`; el anónimo no), dice qué le falta al aviso publicado (`configuracion.legal_aviso_privacidad`) para encender: que exista (sin él la tienda muestra el aviso viejo), que no tenga corchetes del borrador (con el mismo criterio que los Términos), que diga «Vigente desde el {fecha}» con la fecha que citan los Términos vigentes en la cláusula 15.1 y que no prometa copias de seguridad mientras el respaldo con datos no exista (#83; con `true` sí puede). Compara el texto sin el formato del editor del panel (`**negritas**`, `## ` al inicio de una línea y `- ` de las listas): «**Vigente desde el** 16 de diciembre…» cuenta como «Vigente desde el 16 de diciembre…», en el aviso y en la cita de los Términos. Cada pendiente dice en palabras qué falta y qué hacer, sin referencias internas, porque la dueña lo lee en el panel (B7 T0). La usan `/panel/legales` (arriba del editor del aviso) y `saskesita/supabase/snippets/0036_activar.sql` (compuerta `aviso_privacidad`, junto con `contacto_proveedor`: el correo y el WhatsApp de Configuración → Contacto, iguales a los del proveedor; esa no pide SQL nuevo).
- **Sin SQL (B6 T5, T6 y T8).** «Preferencias de cookies» en el pie vuelve a abrir el aviso de cookies y, al pasar de «Aceptar» a «Solo esenciales», recarga la página (D5). La medición de Vercel (`<Analytics beforeSend>`) y GA4 (apagado en la fase 1, D8) no miden las rutas privadas (`src/lib/cookies/rutas-privadas.ts`: el pedido y sus enlaces privados, la cuenta, el panel, el checkout, el acceso, «Avísame», el boletín y `/auth`). El editor del panel rechaza el Aviso con corchetes, porque guardar es publicar (D11).

**Funciones.** Redefine 1, copiada completa desde su definición vigente: `suscribir_boletin(text)` (0024; antes `search_path = public` y la ejecutaban `anon` y `authenticated`). Crea 2: `baja_boletin(uuid)` y `pendientes_aviso_privacidad(boolean)`. Usa sin redefinir `_solo_servidor` y `_config` (0036). No toca políticas. `version_esquema()` sigue en 36.

**Los dos órdenes.**

- Con el código nuevo y el SQL viejo, `/panel/boletin` no descarga la lista (falta `baja_token`), `/boletin/baja/<token>` responde «No pudimos darte de baja» (falta `baja_boletin`) y `/panel/legales` dice «No se pudo revisar el Aviso de privacidad. Recarga la página.». Por eso el SQL va primero.
- Con el SQL nuevo y el código viejo, el formulario viejo del pie falla (llama `suscribir_boletin` como anónimo). Sin clientas y con la tienda apagada es aceptable; el PR se fusiona al final de la cadena, después de verificar la 0050.

**Datos.** No hay datos que migrar: cada suscriptora que ya exista recibe su token al aplicar.

### Previas (solo lectura)

**a) Lo que la 0050 necesita.** Esperado: **ninguna fila**. Cada fila dice qué falta; si sale alguna, **detente**: falta una migración anterior (la 0024, la 0036, la 0045 §1b o la 0049).

```sql
select falta from (
  select f as falta from unnest(array[
    'public.suscribir_boletin(text)', 'public._solo_servidor()', 'public._config(text)',
    'public.dar_plazo_nuevo_preventa(uuid,text,text)'
  ]) as f where to_regprocedure(f) is null
  union all
  select t from unnest(array['public.suscriptores', 'public.terminos_versiones']) as t
   where to_regclass(t) is null
  union all
  select 'política ' || p
    from unnest(array['suscriptores_borra_administradora', 'suscriptores_lee_administradora']) as p
   where not exists (select 1 from pg_policies
                      where schemaname = 'public' and tablename = 'suscriptores' and policyname = p)
  union all
  select 'version_esquema() >= 36' where public.version_esquema() < 36
) x order by 1;
```

**b) Todavía no se aplicó.** Esperado: `true | true | false | 0049 | 20261003004736`.

```sql
select to_regprocedure('public.baja_boletin(uuid)') is null as sin_baja_boletin,
       not exists (select 1 from pg_attribute
                    where attrelid = 'public.suscriptores'::regclass and attname = 'baja_token'
                      and not attisdropped) as sin_baja_token,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida,
       (select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}$') as ultima,
       (select max(version) from supabase_migrations.schema_migrations where version !~ '^\d{4}$') as ultima_larga;
```

Regla «max de 4 dígitos | max de las largas», como en la previa b de la §0045: si `ultima_larga` no es `20261003004736`, **detente** y avisa.

- Si sale `false | false | false | 0050 | 20261003004736`, la 0050 ya está aplicada: pasa a la verificación.
- Si `tienda_encendida` sale en `true`, **detente**: la cadena se aplica con la tienda apagada (Etapa A).

**c) La función que la 0050 redefine, como la dejó la cadena.** El md5 **normalizado** (sin espacios, tabuladores ni saltos de línea) del cuerpo de `suscribir_boletin` es el de la 0024. Normalizado, para que no estorbe la deriva de formato de producción. Esperado: **ninguna fila**. Si sale con `otra definición`, alguien la cambió en producción: **detente** y avisa. Con la 0050 ya aplicada sale con `otra definición`.

```sql
with esperadas(firma, md5) as (values
  ('public.suscribir_boletin(text)', 'b53b9edd0bd36b39263387b918a05568')
)
select e.firma, case when p.oid is null then 'falta' else 'otra definición' end as problema
  from esperadas e
  left join pg_proc p on p.oid = to_regprocedure(e.firma)
 where p.oid is null or md5(regexp_replace(p.prosrc, '[ \t\n\r]+', '', 'g')) <> e.md5
 order by 1;
```

**d) El boletín hoy.** Informativa: cuántos correos hay (cada uno recibe su token al aplicar) y las políticas de la 0045 §1b. Esperado: `<n> | <n> | suscriptores_borra_administradora,suscriptores_lee_administradora`. Si las políticas salen distintas, **detente**: falta la 0045.

```sql
select (select count(*) from public.suscriptores) as suscriptores,
       (select count(*) from public.suscriptores where activo) as activas,
       (select string_agg(policyname, ',' order by policyname) from pg_policies
         where schemaname = 'public' and tablename = 'suscriptores') as politicas;
```

### Aplicar

Lo hace `antes-de-encender.sh`: respaldo del día, previas y `psql --single-transaction -v ON_ERROR_STOP=1` sobre la copia fijada de la 0050. Registra la versión `0050` en `supabase_migrations.schema_migrations` y termina con la verificación. La migración es re-ejecutable: si se corre dos veces, el resultado es el mismo. Espera hasta 5 segundos por el candado de `suscriptores` (agregar la columna reescribe la tabla, que es chica); si alguien se está suscribiendo en ese momento, la migración se cae sin dejar nada a medias y se vuelve a correr. `GUARDA_0050` o «Falta la 0049»: falta una migración anterior; **detente**.

### Verificación (solo lectura)

**1. Los objetos nuevos.** La columna con su valor por omisión, su índice único y las dos funciones nuevas. Esperado: **ninguna fila**; cada fila dice qué falta.

```sql
select falta from (
  select 'columna suscriptores.baja_token (uuid, not null, gen_random_uuid())' as falta
   where not exists (select 1 from pg_attribute a
                       join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
                      where a.attrelid = 'public.suscriptores'::regclass and a.attname = 'baja_token'
                        and not a.attisdropped and a.atttypid = 'uuid'::regtype and a.attnotnull
                        and pg_get_expr(d.adbin, d.adrelid) = 'gen_random_uuid()')
  union all
  select 'índice único suscriptores_baja_token_key'
   where not exists (select 1 from pg_index i
                      where i.indexrelid = to_regclass('public.suscriptores_baja_token_key')
                        and i.indisunique)
  union all
  select 'función ' || f
    from unnest(array['public.baja_boletin(uuid)', 'public.pendientes_aviso_privacidad(boolean)']) as f
   where to_regprocedure(f) is null
) x order by 1;
```

**2. Permisos de las funciones.** Nadie de fuera (`anon`) ejecuta ninguna. El alta y la baja del boletín, solo el servidor (`service_role`). Lo que le falta al aviso lo lee el panel (`authenticated`, con la sesión de la administradora) y el servidor. Esperado: **ninguna fila**. Cada fila dice qué permiso sobra o falta.

```sql
with esperadas(firma, panel, servidor) as (values
  ('public.baja_boletin(uuid)', false, true),
  ('public.pendientes_aviso_privacidad(boolean)', true, true),
  ('public.suscribir_boletin(text)', false, true)
)
select e.firma, x.problema
  from esperadas e
  cross join lateral (select to_regprocedure(e.firma) as oid) p
  cross join lateral (values
    (case when p.oid is null then 'falta' end),
    (case when has_function_privilege('anon', p.oid, 'execute') then 'anon la ejecuta' end),
    (case when has_function_privilege('authenticated', p.oid, 'execute') <> e.panel
          then case when e.panel then 'authenticated ya no la ejecuta' else 'authenticated la ejecuta' end end),
    (case when has_function_privilege('service_role', p.oid, 'execute') <> e.servidor
          then case when e.servidor then 'service_role ya no la ejecuta' else 'service_role la ejecuta' end end)
  ) as x(problema)
 where x.problema is not null
 order by 1, 2;
```

**3. Huella por función.** El md5 del cuerpo de cada función, el mismo que da el archivo de la 0050, y sus atributos (como en la §0045). Esperado: **ninguna fila**.

```sql
with esperadas(firma, md5, atributos) as (values
  ('public.baja_boletin(uuid)', 'd8a6eb559ae2a81aa143189ee58dc54e', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=boolean argumentos=p_token uuid'),
  ('public.pendientes_aviso_privacidad(boolean)', '67912ec1336b710f82cff31f5deda8c0', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=text[] argumentos=p_respaldo_con_datos boolean DEFAULT false'),
  ('public.suscribir_boletin(text)', 'c2d31258c7fd12776363f571a6859492', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=text argumentos=p_email text')
), reales as (
  select e.*, p.oid, md5(p.prosrc) as md5_real,
         concat_ws(' ', case when p.prosecdef then 'definer' else 'invoker' end,
                   case p.provolatile when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                   array_to_string(p.proconfig, ' '),
                   'lenguaje=' || (select l.lanname from pg_language l where l.oid = p.prolang),
                   'strict=' || p.proisstrict::text,
                   'devuelve=' || pg_get_function_result(p.oid),
                   'argumentos=' || pg_get_function_arguments(p.oid)) as atributos_reales
    from esperadas e
    left join pg_proc p on p.oid = to_regprocedure(e.firma)
)
select firma, case when oid is null then 'falta'
                   when md5_real <> md5 then 'otra definición'
                   else 'otros atributos: ' || atributos_reales end as problema
  from reales
 where oid is null or md5_real <> md5 or atributos_reales <> atributos
 order by 1;
```

**4. El boletín, sus políticas y nada se encendió.** Cada suscriptora con su token, sin repetidos; las políticas, las de la 0045 §1b. Esperado: `true | true | suscriptores_borra_administradora,suscriptores_lee_administradora | 36 | false`.

```sql
select (select count(*) from public.suscriptores where baja_token is null) = 0 as todos_con_token,
       (select count(distinct baja_token) = count(*) from public.suscriptores) as tokens_distintos,
       (select string_agg(policyname, ',' order by policyname) from pg_policies
         where schemaname = 'public' and tablename = 'suscriptores') as politicas,
       public.version_esquema() as version_esquema,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida;
```

**5. Lo que le falta al Aviso de privacidad.** Informativa: es la lista que la dueña resuelve en la Etapa B (abajo) y la que revisa el encendido. Hoy no está vacía: el aviso nuevo todavía no se publica. Esperado: una lista que empieza con `aviso_privacidad: …`; `{}` cuando esté listo.

```sql
select public.pendientes_aviso_privacidad() as pendientes;
```

**6. La tienda web responde.** Después de fusionar y del despliegue de Vercel, `/api/health` está en `ok` (lo revisa el script). Además, a mano:

- `/boletin/baja/00000000-0000-4000-8000-000000000000` muestra «¿Ya no quieres recibir el boletín?» con el botón «Darme de baja» (abrir el enlace no da de baja a nadie).
- El pie no muestra el boletín (tienda apagada) y sí muestra «Preferencias de cookies».
- `/panel/legales` dice arriba del editor del Aviso de privacidad lo que le falta (la 5).
- En Vercel (Production): `NEXT_PUBLIC_GA_MEASUREMENT_ID` **no** existe (D8: GA4 apagado en la fase 1) y `NEXT_PUBLIC_SITE_URL` es `https://saskesitashop.com.mx` (lo usa el enlace de baja de la lista). No hay variables nuevas.

### Etapa B (al encender)

- **El aviso nuevo, antes de encender.** La dueña publica en `/panel/legales` el Aviso de privacidad nuevo: «Vigente desde el {la fecha que citan los Términos en la cláusula 15.1}», sin corchetes y sin la línea «[SOLO SI SE ACTIVAN LAS COPIAS…]» (D9 y D10). Cuando la verificación 5 dé `{}`, la compuerta `aviso_privacidad` de `0036_activar.sql` pasa. La compuerta `contacto_proveedor` pide además que el correo y el WhatsApp de Configuración → Contacto sean los del proveedor (D/H05). El cambio a `0036_activar.sql` obliga a volver a fijar su copia en `.superpowers/prod/0036/` y su sha256; lo hace B7, junto con `encender-antes/12-aviso.sql` (`select public.pendientes_aviso_privacidad();`).
- **El boletín (D3).** La herramienta de envío la elige la dueña ([HERRAMIENTA DEL BOLETÍN] del aviso). Antes de cada envío: «Descargar la lista» en `/panel/boletin` y reemplazar la lista completa en la herramienta; al pie de cada boletín, el enlace de baja de cada persona (columna `enlace_baja`). Las bajas que le pidan por correo o WhatsApp, o las que haga la herramienta, se registran con «Dar de baja».
- **Borrar datos de prueba:** incluir los correos de prueba de `suscriptores`.
- **GA4 (D8), solo si algún día se activa.** Antes de poner `NEXT_PUBLIC_GA_MEASUREMENT_ID` en Vercel, en la consola de Google Analytics (analytics.google.com, la propiedad de la tienda): Administrar (Admin) → Recogida y modificación de datos (Data collection and modification) → Flujos de datos (Data streams) → el flujo web de saskesitashop.com.mx → Medición mejorada (Enhanced measurement), el engrane → Visitas a páginas (Page views) → Mostrar configuración avanzada (Show advanced settings) → apagar «Cambios de página basados en eventos del historial del navegador» (Page changes based on browser history events) → Guardar (Save). La tienda manda ella misma cada vista de página (también cuando solo cambia lo que va después del `?`), con el referente limpio y sin las rutas privadas; con esa opción encendida GA4 mandaría otra por su cuenta en cada cambio de página, con la dirección completa (también la de un enlace privado).
- **Después (D10):** con el repositorio ya privado, el respaldo con datos (#83) activo y una restauración probada, publicar una versión nueva del aviso con «Copias de seguridad: cifradas; se borran solas a los 90 días» (la retención de `backup-db.yml` ya es de 90 días) y revisarla con `select public.pendientes_aviso_privacidad(true);`.
- **Textos nuevos para el abogado (B6), para la clienta:**
  - Aviso corto del boletín en el pie (capítulo 6 del documento legal): «{nombre comercial} usa tu correo solo para enviarte su boletín; te das de baja cuando quieras con el enlace de cada boletín, como explica nuestro Aviso de privacidad.» Los mensajes del formulario: «¡Gracias! Te avisaremos de novedades, preventas y ofertas.» (al suscribirse), «El boletín todavía no está disponible.», «Escribe un correo válido.», «No pudimos suscribirte. Recarga la página e inténtalo de nuevo.», «El boletín no está disponible en este momento.» y «Hiciste muchos intentos. Espera un rato y vuelve a intentarlo.».
  - Aviso corto del registro (E/P-10): «{nombre comercial}, de {razón social}, usa tu nombre y correo (o los que nos da Google si entras con Google) para crear y administrar tu cuenta, como explica nuestro Aviso de privacidad.» Pregunta para el abogado: el documento legal (capítulo 6, «Registro de cuenta») solo pone [NOMBRE COMERCIAL] y el plan agregó «de {razón social}»; ¿se queda la razón social en este aviso corto, como en el del checkout, o se quita?
  - Página de baja: «¿Ya no quieres recibir el boletín?», «Si te das de baja, borramos tu correo de la lista y no te enviaremos más boletines.», el botón «Darme de baja»; al terminar, «Listo» y «Borramos tu correo de la lista del boletín.»; si falla, «No pudimos darte de baja» y «Intenta de nuevo en unos minutos o escríbenos desde Contacto y te damos de baja nosotros.».
  - Aviso de cookies: «Usamos lo necesario para que la tienda funcione. Si aceptas, también medimos visitas con Vercel para mejorar la tienda.» (sin «y velocidad» hasta el #107); con GA4, la frase del documento legal («…y Google Analytics, que usa cookies.»): «Usamos lo necesario para que la tienda funcione. Si aceptas, también medimos visitas con Vercel y Google Analytics, que usa cookies.». Los botones «Solo esenciales» y «Aceptar», al volver a abrirlo «Ahora: elegiste «…».», y en el pie «Preferencias de cookies».
  - Al pie de cada boletín (lo pone la dueña en su herramienta): «¿Ya no quieres recibir el boletín? Date de baja aquí: {enlace_baja}».
  - Preguntas que van con estos textos: la 39 (medición de visitas y aviso de cookies: si la medición sin cookies de Vercel pide permiso previo, si el aviso debe nombrar a Vercel y la línea de Google Analytics, D6) y la 46 (boletín: si basta escribir el correo en el pie o hace falta una casilla o una confirmación por correo; mientras, D13: 10 altas por hora por IP y 3 por día por correo).
- **Para la dueña (panel):** «Cómo enviar un boletín» con sus instrucciones, «Descargar la lista», «Dar de baja» con su confirmación («¿Dar de baja a {correo}? Se borra de la lista.», «Sí, dar de baja»), «Antes de encender la tienda, el Aviso de privacidad necesita:» con la lista de la 5 (cada pendiente dice qué falta y qué hacer: «falta publicar el aviso nuevo: pégalo en Textos legales → Aviso de Privacidad y guárdalo (mientras, la tienda muestra el aviso viejo)», «tiene texto entre corchetes del borrador: … Cámbialo por el texto final o bórralo y guárdalo», «los Términos vigentes no dicen la fecha del Aviso de privacidad (cláusula 15.1): antes de encender hay que publicar los Términos con esa fecha», «debe decir «Vigente desde el X», la fecha que citan los Términos: corrige la fecha del aviso y guárdalo» y «menciona copias de seguridad (o respaldos) y la tienda todavía no guarda copias de los datos: quita esa línea del aviso y guárdalo»), «Aviso de privacidad listo para encender la tienda ✓» y, al guardar el aviso con corchetes, «Antes de publicar, llena o borra lo que está entre corchetes: …».
- **Preguntas para el abogado:** la 39 y la 46 (arriba, con los textos), y la de la razón social en el aviso corto del registro.

### Reversa

**Orden:** primero se revierte el código, si ya se fusionó, y después la base. Si solo se revierte la base con el código nuevo publicado, pasa lo de «Los dos órdenes» de arriba (la lista del boletín, la página de baja y la revisión del aviso fallan).

- La corre el script de la cadena (`antes-de-encender.sh`, modo reversa), de la 0050 hacia atrás: es la primera de esa cadena. Si la 0051 está aplicada, su reversa va primero (`aplicar-0051.sh reversa`, §0051): `aplicar-0050.sh` no corre mientras la 0051 tenga su marca o siga en el historial de migraciones. `reversa-0049.sql` no corre mientras la 0050 siga aplicada.
- **Nada la detiene:** la 0050 no deja datos que las funciones de antes cuenten mal.
- Regresa `suscribir_boletin` a su definición de la 0024, copiada literal, con sus permisos de antes (`anon`, `authenticated` y `service_role`): el pie viejo vuelve a suscribir como anónimo, sin origen ni límite.
- Borra `pendientes_aviso_privacidad`, `baja_boletin`, el índice `suscriptores_baja_token_key` y la columna `baja_token`. Sin la 0050, `0036_activar.sql` bloquea el encendido con «aviso_privacidad: falta aplicar la migración 0050».
- **No toca las políticas** de `suscriptores` (son de la 0045 §1b) **ni sus filas**: los correos se quedan, sin su token. Los enlaces «Darme de baja» que ya salieron dejan de servir; si la 0050 se vuelve a aplicar, cada correo recibe un token nuevo y hay que descargar la lista otra vez.
- Es re-ejecutable.

**Verificación tras la reversa.** Dos consultas.

**i) Lo nuevo ya no está.** Esperado: `true | true | true | suscriptores_borra_administradora,suscriptores_lee_administradora`.

```sql
select to_regprocedure('public.baja_boletin(uuid)') is null
         and to_regprocedure('public.pendientes_aviso_privacidad(boolean)') is null as sin_funciones_nuevas,
       not exists (select 1 from pg_attribute
                    where attrelid = 'public.suscriptores'::regclass and attname = 'baja_token'
                      and not attisdropped) as sin_baja_token,
       to_regclass('public.suscriptores_baja_token_key') is null as sin_indice,
       (select string_agg(policyname, ',' order by policyname) from pg_policies
         where schemaname = 'public' and tablename = 'suscriptores') as politicas;
```

**ii) suscribir_boletin, como antes de la 0050.** El md5 del cuerpo es el de la 0024 (el que copia `reversa-0050.sql`), con `search_path = public`, y la ejecutan `anon`, `authenticated` y `service_role`. Esperado: **ninguna fila**. Cada fila dice qué no volvió; con la 0050 todavía aplicada salen `anon ya no la ejecuta`, `authenticated ya no la ejecuta`, `otra definición` y `otro search_path`.

```sql
with esperada(firma, md5) as (values
  ('public.suscribir_boletin(text)', 'acef0f8dd38f92ebfbbee410e189bfa1')
)
select x.problema
  from esperada e
  left join pg_proc p on p.oid = to_regprocedure(e.firma)
  cross join lateral (values
    (case when p.oid is null then 'falta' end),
    (case when md5(p.prosrc) <> e.md5 then 'otra definición' end),
    (case when p.proconfig is distinct from array['search_path=public'] then 'otro search_path' end),
    (case when not has_function_privilege('anon', p.oid, 'execute') then 'anon ya no la ejecuta' end),
    (case when not has_function_privilege('authenticated', p.oid, 'execute') then 'authenticated ya no la ejecuta' end),
    (case when not has_function_privilege('service_role', p.oid, 'execute') then 'service_role ya no la ejecuta' end)
  ) as x(problema)
 where x.problema is not null
 order by 1;
```

### Ensayo en local

Pila local desde cero con `supabase db reset` (0001 a 0050), con `pg_net`. Al cerrar B6 (20-12-2026), con la huella de todo el esquema `public` (las funciones con su cuerpo, permisos y configuración, las columnas, las restricciones, los índices, los triggers, las políticas, los permisos de las tablas, los buckets y las claves de configuración; también los triggers y las políticas de `storage`):

- Desde un `supabase db reset --version 0048`: la 0049 dos veces con `psql -v ON_ERROR_STOP=1` (265 funciones); `reversa-0049.sql` dos veces, la misma huella entre sí e igual a la de la 0048 (260 funciones); y la 0049 otras dos veces, otra vez la misma. La reversa de la 0049 sigue dejando la base como antes de la 0049, también con lo que le agregó B6 T10.
- Encima, la 0050 dos veces (267 funciones, la columna y su índice); `reversa-0050.sql` dos veces, la misma huella entre sí e igual a la de la 0049; y la 0050 otras dos veces, otra vez la misma.
- El `supabase db reset` desde cero (0001 a 0050) dio la misma huella que ese camino con `psql`. Sobre él, la 0050 dos veces, la reversa dos veces (igual a la de la 0049) y la 0050 dos veces más dieron lo mismo.
- `tests/integracion/reversa-0050.test.ts` prueba, en una transacción que se deshace, que:
  - la definición vigente de `suscribir_boletin` antes de la 0050 es la de la 0024 y la reversa la copia literal; la 0050 no define ninguna otra función fuera de las tres, y la reversa no toca políticas;
  - con la huella (md5 de `pg_get_functiondef` y permisos de las tres funciones, la columna, los índices y las políticas de `suscriptores`): la reversa da H0, otra vez H0, la 0050 da H1, otra vez H1 y la reversa vuelve a H0; tras la reversa `suscribir_boletin` tiene el cuerpo exacto de la 0024, `search_path = public` y la ejecutan `anon`, `authenticated` y `service_role`, y las políticas son las mismas;
  - las filas del boletín se quedan, el anónimo vuelve a suscribirse como con el pie viejo, y al aplicar otra vez la 0050 cada fila recibe su token, sin repetidos;
  - la 0050 no aplica sin la 0049 («Falta la 0049») ni sin el boletín de la 0024 (`GUARDA_0050`).
- `tests/integracion/runbook-0050.test.ts` corre en esa pila las previas a, b, c y d, la verificación 1 a 5 y la verificación tras la reversa (i y ii) tal como están escritas aquí. Dan lo esperado; la previa b da `false | false | false | 0050`, porque la 0050 ya estaba aplicada, y la 5 da `{"aviso_privacidad: falta publicar el aviso nuevo: pégalo en Textos legales → Aviso de Privacidad y guárdalo (mientras, la tienda muestra el aviso viejo)"}` (la pila no tiene aviso publicado). Además, la prueba revisa que:
  - la previa a ve lo que falta, la b da `0049` si la última registrada es la 0049, como en producción antes de aplicar, y la d trae las políticas de la 0045;
  - el md5 normalizado de la c es el de la 0024; con la 0050 sale `otra definición`, tras la reversa nada, y un cambio solo de formato no la mueve;
  - la 1 ve una función, el índice o el valor por omisión que faltan; la 2 y la ii, un permiso de más o de menos; la 3, una función con otra definición;
  - los md5 de la 3 son los del archivo de la 0050, y el de la ii, el de la 0024;
  - `docs/runbooks/0036-pedido-confiable.md` lista las compuertas `aviso_privacidad` y `contacto_proveedor` en su tabla y en el Paso 5.
- Las pruebas de las reversas de la 0049 a la 0045 corren antes `reversa-0050.sql` en su transacción (`sin0050`, `tests/helpers/reversas.ts`): con la 0050 en la pila, `reversa-0049.sql` se niega a correr.
- B7 T0 (20-12-2026; los detalles de la revisión de B6): la 0050 con `pendientes_aviso_privacidad` comparando sin el formato del editor y con los pendientes en palabras para la dueña se aplicó dos veces con `psql -v ON_ERROR_STOP=1` encima de la 0049 (también corregida en B7 T0), y la reversa sigue igual (no copia esa función: la borra). La huella de la 3 cambia en `pendientes_aviso_privacidad`. `aviso-privacidad-0050.test.ts` prueba el aviso escrito con el formato del editor (negritas, títulos y listas) y la cita de los Términos en negritas, y que ningún pendiente trae referencias internas.
- La regresión completa del cierre del bloque quedó en verde (20-12-2026): unit, contract, integración, RLS, todos los proyectos de Playwright, la tienda encendida (también en el iPhone), la compilación y el presupuesto de rendimiento. Las cifras están en `saskesita/tests/MATRIZ-DE-PRUEBAS.md` y en el PR.

---

## §0051 · Buscador del panel y ficha de clienta, y «Enviados sin entregar» con una sola regla

Archivos: `saskesita/supabase/migrations/0051_buscador_panel.sql` y su reversa, `saskesita/supabase/reversa/reversa-0051.sql`. Rama: `feat/panel-y-respaldo` (Parte 1 del diseño `docs/superpowers/specs/2026-12-23-buscador-correccion-respaldo-design.md`, y D3, la decisión del usuario del 2026-12-23 sobre «Enviados sin entregar»).

### Qué hace

Cuando una clienta escribe por WhatsApp, la dueña ya no pasa páginas de `/panel/pedidos` para dar con su pedido (inventario R15: FX-04/0, FX-04/1 y FX-04/3). Para eso la 0051 agrega tres funciones de lectura:

- **`buscar_pedidos_panel(p_q, p_limite)`.** Pedidos por número (las mismas formas que `_pedido_por_numero`: «SK-00042», «sk42», «#42» o «42»), por teléfono (7 o más dígitos con espacios, guiones, paréntesis, punto o `+52`; compara los últimos 10) o por texto: cada palabra, sin acentos ni mayúsculas, debe ser el principio de una palabra del número, el correo o el nombre de quien recibe. Si eso no da nada, una segunda pasada tolera un error de dedo (`word_similarity` de 0.6 o más, en palabras de 4 letras o más, como `buscar_catalogo`). Sin los pedidos eliminados, los más recientes primero, 30 por omisión (de 1 a 100). La usan la administradora y la auxiliar.
- **`buscar_clientas_panel(p_q, p_limite)`.** Clientas por teléfono o por texto (nombre y correo), con su número de pedidos (los de su cuenta, sin los eliminados). Solo la administradora.
- **`pedidos_de_clienta_panel(p_cliente_id)`.** Para la ficha `/panel/clientes/<id>`: los pedidos de su cuenta y los de invitada (sin cuenta) con su mismo correo (sin importar mayúsculas) o los mismos últimos 10 dígitos de teléfono, marcados `como_invitada`. No se juntan en la base: solo se muestran juntos. Solo la administradora.

Las tres son `SECURITY INVOKER` (la RLS de la 0045 decide qué filas lee cada quien) y además revisan el rol adentro: sin el rol regresan 0 filas (la RLS sola dejaría a la clienta ver sus propios pedidos). El anónimo no puede llamarlas.

Además (D3), el botón «Ver» de la tarjeta «Enviados sin entregar» de «Hoy», que abría toda la bandeja de `/panel/envios`, abre solo los atorados (`/panel/envios?estado=sin_entregar`). Para que la lista y la tarjeta cuenten lo mismo, la regla sale de `tareas_hoy()` a una función que las dos leen:

- **`_enviados_sin_entregar()`.** Enviados o en reparto cuya última entrada «→ enviado» de la bitácora es de hace más de 20 días hábiles: la misma consulta que tenía la cola, sin cambios. Es interna: no la ejecutan ni el panel (`authenticated`) ni el servidor (`service_role`).
- **`enviados_sin_entregar_panel()`.** La lista del filtro «Sin entregar» de Envíos (el pedido y cuándo salió), del envío más viejo al más reciente. `SECURITY DEFINER` con la puerta de Envíos: la administradora (con su 2FA) o la auxiliar; si no, `ROL_INSUFICIENTE`.
- **`tareas_hoy()`.** Se reemplaza por la de la 0049 con su cola «Enviados sin entregar» leyendo la regla. Nada más cambia: «Hoy» cuenta lo mismo que antes.

**Funciones.** Crea 5 y redefine 1 (`tareas_hoy`, la de la 0049). Usa sin redefinir `es_personal` (0036), `es_administradora` (0034), `word_similarity` (pg_trgm, 0018), `extensions.unaccent` (0038) y `_mas_dias_habiles` (0036). No toca tablas, índices ni políticas. `version_esquema()` sigue en 36. Sin índices nuevos: `tests/integracion/buscador-panel-costo.test.ts` pide 150 ms o menos por búsqueda con 5,000 pedidos y 2,000 clientas.

**Los dos órdenes.**

- Con el código nuevo y el SQL viejo, la caja «Buscar pedido o clienta» aparece pero `/panel/buscar`, la ficha y el filtro «Sin entregar» de Envíos muestran la página de error (las funciones no existen). Por eso el SQL va primero.
- Con el SQL nuevo y el código viejo no cambia nada: nadie llama a las funciones nuevas y «Hoy» cuenta lo mismo.

**Datos.** No hay datos que migrar.

### Previas (solo lectura)

**a) Lo que la 0051 necesita.** Esperado: **ninguna fila**. Cada fila dice qué falta; si sale alguna, **detente**: falta una migración anterior.

```sql
select falta from (
  select f as falta from unnest(array[
    'public.pendientes_aviso_privacidad(boolean)', 'public.es_personal(public.rol_admin[])',
    'public.es_administradora()', 'public.word_similarity(text,text)', 'extensions.unaccent(regdictionary,text)',
    'public.tareas_hoy()', 'public._mas_dias_habiles(timestamptz,integer,boolean)'
  ]) as f where to_regprocedure(f) is null
  union all
  select 'diccionario extensions.unaccent'
   where not exists (select 1 from pg_ts_dict d
                      where d.dictname = 'unaccent' and d.dictnamespace = 'extensions'::regnamespace)
  union all
  select 'columna pedidos.eliminado_en'
   where not exists (select 1 from pg_attribute
                      where attrelid = 'public.pedidos'::regclass and attname = 'eliminado_en' and not attisdropped)
  union all
  select 'version_esquema() >= 36' where public.version_esquema() < 36
) x order by 1;
```

**b) Todavía no se aplicó.** Esperado: `true | false | 0050 | 20261003004736`.

```sql
select to_regprocedure('public.buscar_pedidos_panel(text,integer)') is null
         and to_regprocedure('public.buscar_clientas_panel(text,integer)') is null
         and to_regprocedure('public.pedidos_de_clienta_panel(uuid)') is null
         and to_regprocedure('public._enviados_sin_entregar()') is null
         and to_regprocedure('public.enviados_sin_entregar_panel()') is null as sin_funciones,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida,
       (select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}$') as ultima,
       (select max(version) from supabase_migrations.schema_migrations where version !~ '^\d{4}$') as ultima_larga;
```

Regla «max de 4 dígitos | max de las largas», como en la previa b de la §0045: si `ultima_larga` no es `20261003004736`, **detente** y avisa.

- Si sale `false | false | 0051 | 20261003004736`, la 0051 ya está aplicada: pasa a la verificación.
- Si `tienda_encendida` sale en `true`, **detente**: la 0051 se aplica con la tienda apagada, como la cadena.

**c) tareas_hoy es la de la 0049.** Esperado: `true`. La 0051 la reemplaza completa: si sale `false` con la 0051 sin aplicar (previa b en `true`), alguien la cambió después de la 0049; **detente** y avisa. Con la 0051 ya aplicada sale `false`: pasa a la verificación.

```sql
select md5(p.prosrc) = '2a7c51ce84a3b989343b0b94195b5a1c' as tareas_hoy_de_la_0049
  from pg_proc p
 where p.oid = to_regprocedure('public.tareas_hoy()');
```

### Aplicar

Lo hace `aplicar-0051.sh` (fuera del repositorio, en `.superpowers/scripts/`; lo corre la cadena de las mejoras del panel y también sirve suelto, con los subcomandos `respaldo`, `previas`, `aplicar`, `verificar`, `reversa` y `estado`). Candado: la marca `0050-verificada`, la tienda apagada y el PR de `feat/panel-y-respaldo` sin fusionar (primero el SQL, después el merge). Respaldo del día (roles, esquema y datos, cifrado), las previas de arriba y `psql --single-transaction -v ON_ERROR_STOP=1` sobre la copia fijada en `.superpowers/prod/0051/` (con su huella SHA-256). Registra la versión `0051` en `supabase_migrations.schema_migrations` y termina con la verificación. La migración es re-ejecutable: si se corre dos veces, el resultado es el mismo. No toca tablas, así que no espera candados de las tablas. `GUARDA_0051` o «Falta la 0050»: falta una migración anterior, o `tareas_hoy` no es la de la 0049 (previa c); **detente**.

### Verificación (solo lectura)

**1. Las funciones nuevas.** Esperado: **ninguna fila**; cada fila dice cuál falta.

```sql
select 'función ' || f as falta
  from unnest(array['public.buscar_pedidos_panel(text,integer)', 'public.buscar_clientas_panel(text,integer)',
                    'public.pedidos_de_clienta_panel(uuid)', 'public._enviados_sin_entregar()',
                    'public.enviados_sin_entregar_panel()']) as f
 where to_regprocedure(f) is null
 order by 1;
```

**2. Permisos de las funciones.** Solo el panel (`authenticated`, con la sesión de la dueña o de la auxiliar) ejecuta las cuatro que llama; `_enviados_sin_entregar` (la regla) no la ejecuta nadie de fuera. Ni el anónimo (`anon`) ni el servidor (`service_role`) ejecutan ninguna. Esperado: **ninguna fila**. Cada fila dice qué permiso sobra o falta.

```sql
with esperadas(firma, panel) as (values
  ('public._enviados_sin_entregar()', false),
  ('public.buscar_clientas_panel(text,integer)', true),
  ('public.buscar_pedidos_panel(text,integer)', true),
  ('public.enviados_sin_entregar_panel()', true),
  ('public.pedidos_de_clienta_panel(uuid)', true)
)
select e.firma, x.problema
  from esperadas e
  cross join lateral (select to_regprocedure(e.firma) as oid) p
  cross join lateral (values
    (case when p.oid is null then 'falta' end),
    (case when has_function_privilege('anon', p.oid, 'execute') then 'anon la ejecuta' end),
    (case when e.panel and not has_function_privilege('authenticated', p.oid, 'execute') then 'authenticated ya no la ejecuta' end),
    (case when not e.panel and has_function_privilege('authenticated', p.oid, 'execute') then 'authenticated la ejecuta' end),
    (case when has_function_privilege('service_role', p.oid, 'execute') then 'service_role la ejecuta' end)
  ) as x(problema)
 where x.problema is not null
 order by 1, 2;
```

**3. Huella por función.** El md5 del cuerpo de cada función, el mismo que da el archivo de la 0051, y sus atributos (como en la §0045): las cinco nuevas y `tareas_hoy`. Vale justo después de la 0051: una migración posterior que redefina alguna de estas funciones lo dice en su sección. Esperado: **ninguna fila**.

```sql
with esperadas(firma, md5, atributos) as (values
  ('public._enviados_sin_entregar()', 'd75c7d39c383d6319f146c120d0cd172', 'invoker stable search_path="" lenguaje=sql strict=false devuelve=TABLE(pedido_id uuid, numero text, telefono text, enviado_en timestamp with time zone) argumentos='),
  ('public.buscar_clientas_panel(text,integer)', '9c7d4fcad52505f4e6e5feac20a7f73b', 'invoker stable search_path="" lenguaje=sql strict=false devuelve=TABLE(id uuid, nombre text, email text, telefono text, creado_en timestamp with time zone, pedidos bigint) argumentos=p_q text, p_limite integer DEFAULT 30'),
  ('public.buscar_pedidos_panel(text,integer)', '0dba058a847296bab940abb47160fdb1', 'invoker stable search_path="" lenguaje=sql strict=false devuelve=TABLE(id uuid, numero text, nombre_destinatario text, email text, telefono text, estado estado_pedido, metodo_pago metodo_pago, total numeric, creado_en timestamp with time zone) argumentos=p_q text, p_limite integer DEFAULT 30'),
  ('public.enviados_sin_entregar_panel()', '19efaaa79377fa59b823a192b99b0b20', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=TABLE(pedido_id uuid, enviado_en timestamp with time zone) argumentos='),
  ('public.pedidos_de_clienta_panel(uuid)', '0872978a93d4d7ea950d101d46939c69', 'invoker stable search_path="" lenguaje=sql strict=false devuelve=TABLE(id uuid, numero text, nombre_destinatario text, email text, telefono text, estado estado_pedido, metodo_pago metodo_pago, total numeric, creado_en timestamp with time zone, como_invitada boolean) argumentos=p_cliente_id uuid'),
  ('public.tareas_hoy()', 'cbc2fd2f26a5c01cc76e0f0d350ef5ae', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=')
), reales as (
  select e.*, p.oid, md5(p.prosrc) as md5_real,
         concat_ws(' ', case when p.prosecdef then 'definer' else 'invoker' end,
                   case p.provolatile when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                   array_to_string(p.proconfig, ' '),
                   'lenguaje=' || (select l.lanname from pg_language l where l.oid = p.prolang),
                   'strict=' || p.proisstrict::text,
                   'devuelve=' || pg_get_function_result(p.oid),
                   'argumentos=' || pg_get_function_arguments(p.oid)) as atributos_reales
    from esperadas e
    left join pg_proc p on p.oid = to_regprocedure(e.firma)
)
select firma, case when oid is null then 'falta'
                   when md5_real <> md5 then 'otra definición'
                   else 'otros atributos: ' || atributos_reales end as problema
  from reales
 where oid is null or md5_real <> md5 or atributos_reales <> atributos
 order by 1;
```

**4. Nada se encendió.** Esperado: `36 | false`.

```sql
select public.version_esquema() as version_esquema,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida;
```

**5. La tienda web responde.** Después de fusionar y del despliegue de Vercel, `/api/health` está en `ok`. Además, a mano, con la sesión de la dueña:

- En «Hoy», si sale la tarjeta «Enviados sin entregar», su «Ver» abre Envíos con el filtro «Sin entregar» y el texto «Enviados sin entregar hace más de 20 días hábiles, …», con tantos pedidos como dice la tarjeta.
- La cabecera del panel muestra «Buscar pedido o clienta». Con el número de un pedido lleva directo a su detalle; con un nombre, a `/panel/buscar` con «Pedidos (n)» y «Clientas (n)».
- En `/panel/clientes`, el nombre de cada clienta abre su ficha, con «Datos», «Saldo a favor y puntos», «Direcciones guardadas» y «Pedidos (n)».
- No hay variables nuevas en Vercel.

### Textos nuevos

- **Para la clienta:** ninguno (nada va al abogado).
- **Para la dueña (panel):** en Envíos, el filtro «Sin entregar» y «Enviados sin entregar hace más de 20 días hábiles, del envío más viejo al más reciente.» (D3); la caja («Buscar pedido o clienta», «Número de pedido, correo, nombre o teléfono», «Buscar»); `/panel/buscar` («Buscar», «Escribe el número de pedido, el correo, el nombre o el teléfono (al menos 2 letras o números).», «Resultados para «…»», «Pedidos (n)», «Clientas (n)», «Mostramos los 30 más recientes. Escribe algo más para afinar la búsqueda.», «Ningún pedido coincide.», «Ninguna clienta coincide.», «No encontramos nada con "…".», las columnas «Recibe» y «Cliente», «Sin teléfono», «como invitada» y el enlace «Ver» de cada pedido); la ficha («← Volver a Clientes», «Clienta desde el …», «Datos», «Correo», «Teléfono», «Cómo se registró», «Correo y contraseña», «Google», «Alta», «Saldo a favor y puntos», «Saldo a favor vigente», «Puntos», «Vence el …», «No caduca», «Sin saldo a favor vigente.», «Direcciones guardadas», «Principal», «No tiene direcciones guardadas.», «Pedidos (n)», «Los marcados «como invitada» los hizo sin entrar a su cuenta, con su mismo correo o teléfono.» y «Todavía no tiene pedidos.»).

### Reversa

**Orden:** primero se revierte el código, si ya se fusionó, y después la base. Si solo se revierte la base con el código nuevo publicado, pasa lo de «Los dos órdenes» de arriba (`/panel/buscar`, la ficha y el filtro «Sin entregar» muestran la página de error).

- La corre `aplicar-0051.sh reversa`. Si después de la 0051 se aplicó otra migración que la necesite, la reversa de esa va primero (el script lo revisa con su marca).
- **Nada la detiene:** la 0051 no deja datos.
- Devuelve `tareas_hoy` a la de la 0049 (copia literal, con sus permisos) y borra las cinco funciones nuevas. No toca tablas, índices, políticas ni otras funciones.
- Es re-ejecutable.

**Verificación tras la reversa.** Una consulta.

**i) Lo nuevo ya no está.** Esperado: `true | true` (sin las cinco funciones y con la `tareas_hoy` de la 0049).

```sql
select to_regprocedure('public.buscar_pedidos_panel(text,integer)') is null
       and to_regprocedure('public.buscar_clientas_panel(text,integer)') is null
       and to_regprocedure('public.pedidos_de_clienta_panel(uuid)') is null
       and to_regprocedure('public._enviados_sin_entregar()') is null
       and to_regprocedure('public.enviados_sin_entregar_panel()') is null as sin_funciones_nuevas,
       (select md5(p.prosrc) = '2a7c51ce84a3b989343b0b94195b5a1c'
          from pg_proc p where p.oid = to_regprocedure('public.tareas_hoy()')) as tareas_hoy_de_la_0049;
```

### Ensayo en local

Pila local saskesita (BD 54332), con la 0051 en `saskesita/supabase/migrations/`:

- La 0051 dos veces seguidas con `psql -v ON_ERROR_STOP=1` (re-ejecutable) y `reversa-0051.sql` dos veces: sin las cinco funciones y con la `tareas_hoy` de la 0049; la 0051 otras dos veces: otra vez las cinco.
- `tests/integracion/reversa-0051.test.ts`: la 0051 crea las tres funciones del buscador y las dos de «Enviados sin entregar», y redefine `tareas_hoy` (la de la 0049 con esa cola leyendo la regla, que es la consulta de antes, línea por línea); la reversa quita las cinco y trae la `tareas_hoy` de la 0049 literal (sin políticas, con `begin;` y `commit;` en su propia línea); con `PRUEBA_ENCENDIDO=1`, en una transacción que se deshace, la reversa da H0, otra vez H0, la 0051 da H1, otra vez H1 y la reversa vuelve a H0 (funciones, permisos, políticas de `pedidos` y `clientes`, `version_esquema()` y `tareas_hoy`), y la 0051 no aplica sin la 0050, sin lo que usa ni sobre otra `tareas_hoy`.
- `tests/integracion/runbook-0051.test.ts` corre las previas a, b y c, la verificación 1 a 4 y la verificación tras la reversa tal como están escritas aquí, y ve lo que falta, un permiso de más o de menos y una función con otra definición u otros atributos. La previa b da `0050` con el historial como el de producción.
- `tests/integracion/enviados-sin-entregar.test.ts`: la lista trae lo que cuenta la cola de «Hoy» en la misma foto de la base, solo la leen la administradora (con su 2FA) y la auxiliar, y la regla cuenta los días hábiles que dicen los textos (`DIAS_HABILES_SIN_ENTREGAR`).
- `tests/integracion/buscador-panel.test.ts` (las formas del número, el correo, el nombre sin acentos, el teléfono, el error de dedo, los eliminados, el tope y la ficha con los pedidos de invitada), `tests/rls/buscador-panel.test.ts` (lo que recibe cada rol por la API) y `tests/integracion/buscador-panel-costo.test.ts` (150 ms o menos con 5,000 pedidos y 2,000 clientas).
- `aplicar-0051.sh` se ensaya contra la pila local con `.superpowers/scripts/pruebas/probar-aplicar-0051.sh` (fuera del repositorio), desde `npx supabase db reset --version 0050` y con el historial como el de producción: sus candados, el camino completo, la reversa y la vuelta hacia adelante.

---

## §0052 · Corregir los datos de entrega de un pedido

Archivos: `saskesita/supabase/migrations/0052_corregir_envio.sql` y su reversa, `saskesita/supabase/reversa/reversa-0052.sql`. Diseño: `docs/superpowers/specs/2026-12-23-buscador-correccion-respaldo-design.md`, Parte 2.

### Qué hace

- **`corregir_envio_pedido(p_pedido_id, p_datos, p_motivo)`, nueva (inventario FX-05/0).** Solo la administradora (la ejecuta `authenticated` y revisa el rol adentro). Corrige quién recibe, la calle, la ciudad, el estado, el código postal, el teléfono y, en contra entrega, el punto de entrega de un pedido que todavía no sale: `pendiente_pago`, `por_validar`, `pagado`, `preventa_anticipo` o `en_preparacion`, y sin lo de existencia enviado (un mixto). El teléfono cambia en `pedidos.telefono` y en `direccion_envio`; las demás claves de `direccion_envio` se quedan. No cambia el costo de envío, el total, «Mis direcciones» ni los topes de pedidos abiertos.
- **Revisa en la base** (y el panel antes): quién recibe, la calle, la ciudad y el CP no vacíos (`DIRECCION_REQUERIDA`); el teléfono de México de 10 dígitos, obligatorio en contra entrega (`TELEFONO_INVALIDO`); en contra entrega, CP de Acapulco (`CONTRA_ENTREGA_FUERA_ZONA`) y uno de los 4 puntos (`PUNTO_INVALIDO`); el motivo de 5 a 500 caracteres (`MOTIVO_CORRECCION_INVALIDO`); un pedido que ya salió o está cerrado (`ENTREGA_YA_NO_EDITABLE`). Con los mismos datos responde `{ok: true, sin_cambio: true}` y no toca nada (el teléfono de hoy es el de la dirección o, si no trae, el del pedido; vacío vale igual que `null` o que no estar).
- **Constancia y aviso.** Deja el antes y el después, con el motivo, en `auditoria_pedidos` (`CORREGIR_ENVIO`, «Corrigió los datos de entrega» en la bitácora del panel); borra el `render` de los avisos pendientes del pedido (se vuelven a armar con lo nuevo); descarta el `envio_corregido` que siguiera pendiente (`reemplazado`) y encola uno nuevo a la clienta con el `auditoria_id`. Con la tienda apagada nace descartado (`inactivo`), como todos. El correo lo arma el trabajador: lee la dirección de la bitácora al enviar y del teléfono solo pone los últimos 4 dígitos.
- **El comentario de `pedidos.direccion_envio`** ya no dice «inmutable».

**Funciones.** Crea 1: `corregir_envio_pedido(uuid, jsonb, text)`. Usa sin redefinir `es_personal` y `_encolar_aviso` (0036). No toca políticas ni tablas. `version_esquema()` sigue en 36.

**Los dos órdenes.**

- Con el código nuevo y el SQL viejo, «Guardar datos de entrega» falla con «No pudimos completar la acción. Inténtalo de nuevo.» (falta la función); lo demás del panel sigue igual. Por eso el SQL va primero.
- Con el SQL nuevo y el código viejo no cambia nada: nadie llama a la función.

**Datos.** No hay datos que migrar.

### Previas (solo lectura)

**a) Lo que la 0052 necesita.** Esperado: **ninguna fila**. Cada fila dice qué falta; si sale alguna, **detente**: falta una migración anterior (la 0017, la 0036 o la 0051).

```sql
select falta from (
  select f as falta from unnest(array[
    'public.es_personal(public.rol_admin[])',
    'public._encolar_aviso(uuid,text,text,jsonb,text,timestamptz,timestamptz)',
    'public.buscar_pedidos_panel(text,integer)'
  ]) as f where to_regprocedure(f) is null
  union all
  select t from unnest(array['public.auditoria_pedidos', 'public.avisos']) as t where to_regclass(t) is null
  union all
  select 'columna pedidos.' || c
    from unnest(array['direccion_envio', 'telefono', 'existencia_enviada_en', 'eliminado_en']) as c
   where not exists (select 1 from pg_attribute
                      where attrelid = 'public.pedidos'::regclass and attname = c and not attisdropped)
  union all
  select 'version_esquema() >= 36' where public.version_esquema() < 36
) x order by 1;
```

**b) Todavía no se aplicó.** Esperado: `true | false | 0051 | 20261003004736`.

```sql
select to_regprocedure('public.corregir_envio_pedido(uuid,jsonb,text)') is null as sin_corregir_envio,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida,
       (select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}$') as ultima,
       (select max(version) from supabase_migrations.schema_migrations where version !~ '^\d{4}$') as ultima_larga;
```

Regla «max de 4 dígitos | max de las largas», como en la previa b de la §0045: si `ultima_larga` no es `20261003004736`, **detente** y avisa.

- Si sale `false | false | 0052 | 20261003004736`, la 0052 ya está aplicada: pasa a la verificación.
- Si `tienda_encendida` sale en `true`, **detente**: esta cadena se aplica con la tienda apagada.

**c) El comentario de la dirección, como lo dejó la 0001.** Esperado: `true`. Con la 0052 ya aplicada sale `false`. En producción la columna no tiene comentario: allá faltan los comentarios de columna de la 0001, según lo medido el 2026-12-11 al aplicar la 0036. Sin comentario también sale `true`.

```sql
select coalesce(col_description('public.pedidos'::regclass,
         (select attnum from pg_attribute
           where attrelid = 'public.pedidos'::regclass and attname = 'direccion_envio')::int)
       = 'Snapshot JSON de la dirección de envío (inmutable).', true) as comentario_de_antes;
```

### Aplicar

Lo hace `mejoras-panel.sh` (o `aplicar-0052.sh` suelto): respaldo del día, previas y `psql --single-transaction -v ON_ERROR_STOP=1` sobre la copia fijada de la 0052. Registra la versión `0052` en `supabase_migrations.schema_migrations` y termina con la verificación. La migración es re-ejecutable. Espera hasta 5 segundos por los candados; si no los consigue, se cae sin dejar nada a medias y se vuelve a correr. `GUARDA_0052` o «Falta la 0051»: falta una migración anterior; **detente**.

### Verificación (solo lectura)

**1. La función nueva y el comentario.** Esperado: **ninguna fila**; cada fila dice qué falta.

```sql
select falta from (
  select 'función public.corregir_envio_pedido(uuid,jsonb,text)' as falta
   where to_regprocedure('public.corregir_envio_pedido(uuid,jsonb,text)') is null
  union all
  select 'comentario nuevo de pedidos.direccion_envio'
   where coalesce(col_description('public.pedidos'::regclass,
           (select attnum from pg_attribute
             where attrelid = 'public.pedidos'::regclass and attname = 'direccion_envio')::int), '')
         not like 'Snapshot JSON de la dirección de envío. Solo cambia con corregir_envio_pedido (0052)%'
) x order by 1;
```

**2. Permisos de la función.** Nadie de fuera (`anon`) ni el servidor (`service_role`) la ejecuta; el panel sí (`authenticated`, con la sesión de la administradora: el rol se revisa adentro). Esperado: **ninguna fila**. Cada fila dice qué permiso sobra o falta.

```sql
with esperadas(firma, panel, servidor) as (values
  ('public.corregir_envio_pedido(uuid,jsonb,text)', true, false)
)
select e.firma, x.problema
  from esperadas e
  cross join lateral (select to_regprocedure(e.firma) as oid) p
  cross join lateral (values
    (case when p.oid is null then 'falta' end),
    (case when has_function_privilege('anon', p.oid, 'execute') then 'anon la ejecuta' end),
    (case when has_function_privilege('authenticated', p.oid, 'execute') <> e.panel
          then case when e.panel then 'authenticated ya no la ejecuta' else 'authenticated la ejecuta' end end),
    (case when has_function_privilege('service_role', p.oid, 'execute') <> e.servidor
          then case when e.servidor then 'service_role ya no la ejecuta' else 'service_role la ejecuta' end end)
  ) as x(problema)
 where x.problema is not null
 order by 1, 2;
```

**3. Huella por función.** El md5 del cuerpo, el mismo que da el archivo de la 0052, y sus atributos (como en la §0045). Esperado: **ninguna fila**.

```sql
with esperadas(firma, md5, atributos) as (values
  ('public.corregir_envio_pedido(uuid,jsonb,text)', '63cf4ae3351bebe9676f10495755ff60', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_datos jsonb, p_motivo text')
), reales as (
  select e.*, p.oid, md5(p.prosrc) as md5_real,
         concat_ws(' ', case when p.prosecdef then 'definer' else 'invoker' end,
                   case p.provolatile when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                   array_to_string(p.proconfig, ' '),
                   'lenguaje=' || (select l.lanname from pg_language l where l.oid = p.prolang),
                   'strict=' || p.proisstrict::text,
                   'devuelve=' || pg_get_function_result(p.oid),
                   'argumentos=' || pg_get_function_arguments(p.oid)) as atributos_reales
    from esperadas e
    left join pg_proc p on p.oid = to_regprocedure(e.firma)
)
select firma, case when oid is null then 'falta'
                   when md5_real <> md5 then 'otra definición'
                   else 'otros atributos: ' || atributos_reales end as problema
  from reales
 where oid is null or md5_real <> md5 or atributos_reales <> atributos
 order by 1;
```

**4. Nada se encendió.** Esperado: `36 | false`.

```sql
select public.version_esquema() as version_esquema,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida;
```

**5. La tienda web responde.** Después de fusionar y del despliegue de Vercel, `/api/health` está en `ok` (lo revisa `mejoras-panel.sh`). A mano, con la sesión de la administradora: en `/panel/pedidos/<un pedido que no ha salido>` la sección «Dirección de envío» tiene el botón «Corregir»; en uno enviado, no.

### Reversa

**Orden:** primero se revierte el código, si ya se fusionó, y después la base. Si solo se revierte la base con el código nuevo publicado, pasa lo de «Los dos órdenes» de arriba («Guardar datos de entrega» falla con el mensaje genérico).

- La corre `mejoras-panel.sh reversa` (o `aplicar-0052.sh reversa`): es la primera, antes que la de la 0051.
- **Nada la detiene:** la 0052 no deja datos que las funciones de antes cuenten mal.
- Quita `corregir_envio_pedido` y regresa el comentario de `pedidos.direccion_envio` al de la 0001.
- **Los datos se quedan:** las direcciones y los teléfonos ya corregidos (así se entregan esos pedidos), sus filas `CORREGIR_ENVIO` de la bitácora y los avisos `envio_corregido`. Con el código revertido, un `envio_corregido` pendiente se descarta solo (`sin_plantilla`).
- Es re-ejecutable.

**i) Lo nuevo ya no está.** Esperado: `true | true`.

```sql
select to_regprocedure('public.corregir_envio_pedido(uuid,jsonb,text)') is null as sin_corregir_envio,
       col_description('public.pedidos'::regclass,
         (select attnum from pg_attribute
           where attrelid = 'public.pedidos'::regclass and attname = 'direccion_envio')::int)
       = 'Snapshot JSON de la dirección de envío (inmutable).' as comentario_de_antes;
```

### Ensayo en local

- La 0052 dos veces con `psql -v ON_ERROR_STOP=1`, `reversa-0052.sql` dos veces y la 0052 dos veces más, sin errores; `npx supabase db reset` desde cero (0001 a 0052) deja la misma función.
- `tests/integracion/corregir-envio.test.ts`: roles (auxiliar, almacén y clienta: `ROL_INSUFICIENTE`), cada estado permitido y cada uno que no, el mixto con lo de existencia enviado, el pedido eliminado, cada validación, contra entrega (fuera de Acapulco, punto inválido, sin teléfono), el teléfono en los dos lugares y las demás claves intactas, `sin_cambio` (también con la dirección sin teléfono como la deja el checkout), la bitácora, el `render` borrado, el aviso encolado y el anterior reemplazado, y el dinero sin cambios.
- `tests/integracion/reversa-0052.test.ts`, en una transacción que se deshace: reversa → H0 dos veces, 0052 → H1 dos veces, reversa → H0; y la 0052 no aplica sin la 0051 («Falta la 0051»).
- `tests/integracion/runbook-0052.test.ts` corre aquí las previas a, b y c, la verificación 1 a 4 y la i tras la reversa tal como están escritas; la 1 ve la función que falta, la 2 un permiso de más y la 3 otra definición u otros atributos; la c da `true` sin comentario (como en producción) y `false` con otro; el md5 de la 3 es el del archivo de la 0052.
- `aplicar-0052.sh` (respaldo, previas, aplicar, reversa y otra vez aplicar) y `mejoras-panel.sh` (plan, la cadena completa, una segunda corrida que no hace nada, el PR cambiado desde la revisión y la reversa) se ensayaron con `DESTINO=local` y gh y curl falsos (`.superpowers/scripts/pruebas/probar-mejoras-panel.sh`).

### Textos nuevos para el abogado

Para la clienta (correo «envio_corregido»):

- Asunto: «Actualizamos los datos de entrega de tu pedido {número}».
- Título: «Actualizamos los datos de entrega de tu pedido».
- «Cambiamos los datos de entrega del pedido {número}. Así quedaron:»
- Las filas «Quién recibe», «Calle y número», «Ciudad», «Estado», «Código postal», «Punto de entrega» (solo contra entrega) y «Teléfono: termina en {4 dígitos}».
- «Si tú no pediste este cambio, escríbenos por WhatsApp o desde Contacto.»

Para la dueña (panel; no van a la clienta): «Corregir», «Nombre de quien recibe», «Calle y número», «Ciudad», «Estado», «Código postal», «Teléfono (WhatsApp)», «Punto de entrega», «Elige un punto», «Motivo de la corrección», «La clienta recibe un correo con los datos nuevos. El costo de envío y el total no cambian.», «Guardar datos de entrega», «Volver», «La contra entrega solo es en Acapulco: para mandarlo a otra ciudad, cancela este pedido y que la clienta haga uno nuevo.», «Completa quién recibe, la calle y número, la ciudad y el código postal.», «Este pedido ya salió o está cerrado: sus datos de entrega ya no se pueden cambiar.», «El teléfono debe tener 10 dígitos.», «Escribe el motivo (de 5 a 500 caracteres).» y, en la bitácora, «Corrigió los datos de entrega».

Pregunta para el abogado: ¿basta con avisar por correo a la clienta cuando la tienda corrige sus datos de entrega a petición suya, o hace falta guardar algo más que el motivo escrito por la dueña?

---

## §0053 · Chat entre clientas y la tienda

Archivos: `saskesita/supabase/migrations/0053_chat.sql` y su reversa, `saskesita/supabase/reversa/reversa-0053.sql`. Diseño: `docs/superpowers/specs/2026-12-24-chat-tienda-design.md`, secciones 6 a 12 y 16.

### Qué hace

- **Tres tablas nuevas:** `conversaciones` (una por clienta con cuenta o por pedido de invitada), `mensajes` y `mensajes_fotos`. Con RLS: el panel (`authenticated`, administradora y auxiliar) solo las lee; nadie las escribe directo. Un disparador (`mensajes_inmutables`) impide cambiar un mensaje ya mandado.
- **Un depósito privado, `mensajes`,** de 5 MB por foto, solo JPEG, PNG y WebP, con una política de lectura para el personal (`mensajes_select_personal`).
- **Funciones.** Crea 23: 16 que se llaman desde fuera (6 de la clienta y `fotos_mensajes_por_borrar`, que ejecuta solo el servidor; 9 del panel, que ejecuta `authenticated` y revisan el rol adentro) y 7 internas, contando la del disparador, que no ejecuta nadie de fuera. Redefine 4, con sus mismos permisos: `_premisa_aviso` y `_render_aviso` (avisos del chat, sección 9 del diseño), `mantenimiento_diario` (el borrado a los 12 meses y de las fotos que no se mandaron, sección 12) y `tareas_hoy` (la cola «Mensajes sin contestar», sección 11). Usa sin redefinir `es_personal`, `_encolar_aviso`, `_acceso_pedido`, `consumir_rate_limit` y `_solo_servidor` (0036) y `extensions.unaccent`. `version_esquema()` sigue en 36.
- **Para borrar una cuenta a mano,** no lo hagas a las 04:30 del Centro: es cuando corre el mantenimiento (`mantenimiento_diario`).
- **Con la tienda apagada** las funciones de la clienta y las del panel que escriben responden `CHAT_NO_DISPONIBLE`; las lecturas del panel, marcar leída y resolver funcionan siempre.
- **El día de la cuota no es uno solo.** Las 200 fotos al día de toda la tienda web se cuentan con el día UTC de `consumir_rate_limit` (ventana fija alineada al epoch, `0029:22-26`: cambia a las 00:00 UTC, que son las 18:00 del Centro); los 150 MB, desde las 00:00 del Centro. Es la misma mezcla de ventanas de la cuota de los comprobantes (diseño 10).
- **Las huellas de antes.** La de §0046 («5. Huella por función») deja de valer para `mantenimiento_diario`, y la de §0051 («3. Huella por función») para `tareas_hoy`: la 0053 las redefine. `_premisa_aviso` y `_render_aviso` no tienen huella fijada; la previa c revisa las cuatro.

**Los dos órdenes.**

- Con el código nuevo y el SQL viejo, lo que de verdad se cae es el respaldo diario, entero (copia el depósito `mensajes`, que no existe). Lo demás no se cae, pero se llena Sentry y el chat queda apagado: el contador «Mensajes» del panel da 0 sin error (`layout.tsx`); «Mi pedido» vuelve a WhatsApp, con un aviso a Sentry por visita (`leer.ts`); el detalle de un pedido manda avisos a Sentry; `/panel/mensajes` y «Mi cuenta → Mensajes» muestran su error; y el cron manda un aviso a Sentry al día (`cron.fotos_mensajes.fallo`). Por eso el SQL va primero.
- Con el SQL nuevo y el código viejo no cambia nada: con la tienda apagada el chat responde `CHAT_NO_DISPONIBLE`; `tareas_hoy` trae una cola de más, que el panel de hoy ignora, y `mantenimiento_diario` regresa ceros de más.

**Datos.** No hay datos que migrar.

### Previas (solo lectura)

**a) Lo que la 0053 necesita.** Esperado: **ninguna fila**. Cada fila dice qué falta; si sale alguna, **detente**: falta una migración anterior (la 0036, la 0039, la 0046, la 0051 o la 0052) o la extensión `unaccent`.

```sql
select falta from (
  select f as falta from unnest(array[
    'public.corregir_envio_pedido(uuid,jsonb,text)',
    'public.es_personal(public.rol_admin[])',
    'public._encolar_aviso(uuid,text,text,jsonb,text,timestamptz,timestamptz)',
    'public._acceso_pedido(text,text,uuid)',
    'public.consumir_rate_limit(text,integer,integer)',
    'public._solo_servidor()',
    'extensions.unaccent(regdictionary,text)',
    'public.tareas_hoy()',
    'public.mantenimiento_diario()',
    'public._premisa_aviso(public.avisos)',
    'public._render_aviso(public.avisos)'
  ]) as f where to_regprocedure(f) is null
  union all
  select 'diccionario extensions.unaccent'
   where not exists (select 1 from pg_ts_dict d
                      where d.dictname = 'unaccent' and d.dictnamespace = 'extensions'::regnamespace)
  union all
  select t from unnest(array['public.clientes', 'public.pedidos', 'public.pedido_accesos',
                             'public.usuarios_admin', 'public.avisos']) as t
   where to_regclass(t) is null
  union all
  select 'version_esquema() >= 36' where public.version_esquema() < 36
) x order by 1;
```

**b) Todavía no se aplicó.** Esperado: `t|f|0052|20261003004736`.

```sql
select to_regclass('public.conversaciones') is null as sin_chat,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida,
       (select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}$') as ultima,
       (select max(version) from supabase_migrations.schema_migrations where version !~ '^\d{4}$') as ultima_larga;
```

Regla «max de 4 dígitos | max de las largas», como en la previa b de la §0045: si `ultima_larga` no es `20261003004736`, **detente** y avisa.

- Si sale `f|f|0053|20261003004736`, la 0053 ya está aplicada: pasa a la verificación.
- Si `tienda_encendida` sale en `t`, **detente**: esta cadena se aplica con la tienda apagada.

**c) Las cuatro funciones que la 0053 redefine, como las dejó la cadena.** Esperado: **ninguna fila**. Compara el md5 del cuerpo sin espacios (como la previa c de la §0049): `mantenimiento_diario` de la 0046, `tareas_hoy` de la 0051, y `_premisa_aviso` y `_render_aviso` de la 0039. Si sale alguna, **detente**: producción tiene otra versión. Con la 0053 ya aplicada salen las cuatro como «otra definición».

```sql
with esperadas(firma, md5) as (values
  ('public._premisa_aviso(public.avisos)', '71de5b6d6e43ef6949cae24dd72c83eb'),
  ('public._render_aviso(public.avisos)', '9287fed1c912a7884601615492487cd3'),
  ('public.mantenimiento_diario()', 'e2e83a3b5ef061e34780c5274ede49d3'),
  ('public.tareas_hoy()', '6102b5d2ad183b1e9c734ddd07b33df4')
)
select e.firma, case when p.oid is null then 'falta' else 'otra definición' end as problema
  from esperadas e
  left join pg_proc p on p.oid = to_regprocedure(e.firma)
 where p.oid is null or md5(regexp_replace(p.prosrc, '[ \t\n\r]+', '', 'g')) <> e.md5
 order by 1;
```

**d) Nada del chat existe todavía.** Esperado: **ninguna fila**. Cada fila dice qué ya existe; si sale alguna y la b no dijo que la 0053 ya está aplicada, **detente** y avisa.

```sql
select existe from (
  select t as existe from unnest(array['public.conversaciones', 'public.mensajes', 'public.mensajes_fotos']) as t
   where to_regclass(t) is not null
  union all
  select 'depósito mensajes' where exists (select 1 from storage.buckets where id = 'mensajes')
  union all
  select 'política storage.objects.mensajes_select_personal'
   where exists (select 1 from pg_policies
                  where schemaname = 'storage' and tablename = 'objects' and policyname = 'mensajes_select_personal')
  union all
  select 'función public.' || p.oid::regprocedure::text
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname = any (array['_mensajes_inmutables', '_chat_texto', '_chat_crear_conversacion',
       '_chat_conversacion_clienta', '_chat_fotos_vivas', '_chat_sin_leer_desde', '_chat_registrar_mensaje',
       'mensajes_clienta', 'enviar_mensaje_clienta', 'autorizar_foto_clienta', 'registrar_foto_clienta',
       'marcar_leida_clienta', 'foto_clienta', 'bandeja_mensajes_panel', 'conversacion_panel',
       'enviar_mensaje_panel', 'abrir_conversacion_panel', 'marcar_leida_panel', 'resolver_conversacion_panel',
       'autorizar_foto_panel', 'registrar_foto_panel', 'mensajes_de_pedido_panel', 'fotos_mensajes_por_borrar'])
) x order by 1;
```

**e) La tarea de avisos.** Informativa. En producción debe salir `avisos-saskesita|*/5 * * * *|t`: se programó en la Etapa A (marca `0036-avisos-verificada`). En la base local no existe. Si falta, la 0053 se aplica igual, pero hay que programarla (`saskesita/supabase/snippets/0036_programar_avisos.sql`) antes de la Etapa B; sin ella, los correos de los 15 minutos esperan al cron diario de Vercel.

```sql
select jobname, schedule, active from cron.job where jobname = 'avisos-saskesita';
```

### Aplicar

Lo hace `chat.sh` (o `aplicar-0053.sh` suelto): respaldo del día, previas y `psql --single-transaction -v ON_ERROR_STOP=1` sobre la copia fijada de la 0053. Registra la versión `0053` en `supabase_migrations.schema_migrations` y termina con la verificación. La migración es re-ejecutable. Espera hasta 5 segundos por los candados; si no los consigue, se cae sin dejar nada a medias y se vuelve a correr. «Falta la 0052» o `GUARDA_0053`: falta una migración anterior o una de las cuatro funciones no es la de la cadena; **detente**.

### Verificación (solo lectura)

**1. Tablas, depósito, políticas y funciones.** Esperado: **ninguna fila**; cada fila dice qué falta.

```sql
select falta from (
  select 'tabla ' || t as falta from unnest(array['public.conversaciones', 'public.mensajes', 'public.mensajes_fotos']) as t
   where to_regclass(t) is null
  union all
  select 'RLS en ' || c.oid::regclass::text
    from pg_class c
   where c.oid in (select to_regclass(t) from unnest(array['public.conversaciones', 'public.mensajes', 'public.mensajes_fotos']) as t)
     and not c.relrowsecurity
  union all
  select 'depósito mensajes'
   where not exists (select 1 from storage.buckets b
                      where b.id = 'mensajes' and not b.public and b.file_size_limit = 5242880
                        and b.allowed_mime_types is not null
                        and (select array_agg(m order by m) from unnest(b.allowed_mime_types) as m)
                            = array['image/jpeg', 'image/png', 'image/webp'])
  union all
  select 'política ' || x from unnest(array[
    'public.conversaciones.conversaciones_lee_personal',
    'public.mensajes.mensajes_lee_personal',
    'public.mensajes_fotos.mensajes_fotos_lee_personal',
    'storage.objects.mensajes_select_personal'
  ]) as x
   where not exists (select 1 from pg_policies p where p.schemaname || '.' || p.tablename || '.' || p.policyname = x)
  union all
  select 'índice ' || i from unnest(array['public.idx_mensajes_creado_en', 'public.idx_mensajes_acceso']) as i
   where to_regclass(i) is null
  union all
  select 'disparador mensajes_inmutables'
   where not exists (select 1 from pg_trigger g
                      where g.tgname = 'mensajes_inmutables' and g.tgrelid = to_regclass('public.mensajes')
                        and g.tgfoid = to_regprocedure('public._mensajes_inmutables()'))
  union all
  select 'función ' || f from unnest(array[
    'public._mensajes_inmutables()',
    'public._chat_texto(text)',
    'public._chat_crear_conversacion(uuid,uuid)',
    'public._chat_conversacion_clienta(text,text,uuid,boolean)',
    'public._chat_fotos_vivas(uuid)',
    'public._chat_sin_leer_desde(uuid,text,bigint)',
    'public._chat_registrar_mensaje(uuid,text,uuid,uuid,uuid,text,uuid[],bigint)',
    'public.mensajes_clienta(text,text,uuid,bigint,bigint)',
    'public.enviar_mensaje_clienta(text,text,uuid,text,text,uuid[],bigint)',
    'public.autorizar_foto_clienta(text,text,uuid,text,integer)',
    'public.registrar_foto_clienta(text,text,uuid,text,text)',
    'public.marcar_leida_clienta(text,text,uuid,bigint)',
    'public.foto_clienta(text,text,uuid,uuid)',
    'public.bandeja_mensajes_panel(text,text,integer)',
    'public.conversacion_panel(uuid,bigint,bigint)',
    'public.enviar_mensaje_panel(uuid,uuid,text,uuid[],bigint)',
    'public.abrir_conversacion_panel(uuid,uuid)',
    'public.marcar_leida_panel(uuid,bigint)',
    'public.resolver_conversacion_panel(uuid)',
    'public.autorizar_foto_panel(uuid,text,integer)',
    'public.registrar_foto_panel(uuid,text,text)',
    'public.mensajes_de_pedido_panel(uuid,integer)',
    'public.fotos_mensajes_por_borrar(integer)'
  ]) as f where to_regprocedure(f) is null
) x order by 1;
```

**2. Permisos de las funciones y de las tablas.** Nadie de fuera (`anon`) ejecuta ninguna. Las seis de la clienta y `fotos_mensajes_por_borrar`, solo el servidor (`service_role`); las nueve del panel, solo `authenticated` (con la sesión de la dueña o de la auxiliar: el rol se revisa adentro); las siete internas, nadie; `tareas_hoy`, `authenticated` y `service_role`, como antes; `mantenimiento_diario`, `_premisa_aviso` y `_render_aviso`, nadie, como antes. Las tres tablas: solo `select` para `authenticated`. Esperado: **ninguna fila**. Cada fila dice qué permiso sobra o falta.

```sql
with esperadas(firma, panel, servidor) as (values
  ('public._mensajes_inmutables()', false, false),
  ('public._chat_texto(text)', false, false),
  ('public._chat_crear_conversacion(uuid,uuid)', false, false),
  ('public._chat_conversacion_clienta(text,text,uuid,boolean)', false, false),
  ('public._chat_fotos_vivas(uuid)', false, false),
  ('public._chat_sin_leer_desde(uuid,text,bigint)', false, false),
  ('public._chat_registrar_mensaje(uuid,text,uuid,uuid,uuid,text,uuid[],bigint)', false, false),
  ('public.mensajes_clienta(text,text,uuid,bigint,bigint)', false, true),
  ('public.enviar_mensaje_clienta(text,text,uuid,text,text,uuid[],bigint)', false, true),
  ('public.autorizar_foto_clienta(text,text,uuid,text,integer)', false, true),
  ('public.registrar_foto_clienta(text,text,uuid,text,text)', false, true),
  ('public.marcar_leida_clienta(text,text,uuid,bigint)', false, true),
  ('public.foto_clienta(text,text,uuid,uuid)', false, true),
  ('public.bandeja_mensajes_panel(text,text,integer)', true, false),
  ('public.conversacion_panel(uuid,bigint,bigint)', true, false),
  ('public.enviar_mensaje_panel(uuid,uuid,text,uuid[],bigint)', true, false),
  ('public.abrir_conversacion_panel(uuid,uuid)', true, false),
  ('public.marcar_leida_panel(uuid,bigint)', true, false),
  ('public.resolver_conversacion_panel(uuid)', true, false),
  ('public.autorizar_foto_panel(uuid,text,integer)', true, false),
  ('public.registrar_foto_panel(uuid,text,text)', true, false),
  ('public.mensajes_de_pedido_panel(uuid,integer)', true, false),
  ('public.fotos_mensajes_por_borrar(integer)', false, true),
  ('public._premisa_aviso(public.avisos)', false, false),
  ('public._render_aviso(public.avisos)', false, false),
  ('public.mantenimiento_diario()', false, false),
  ('public.tareas_hoy()', true, true)
), tablas(firma) as (values ('public.conversaciones'), ('public.mensajes'), ('public.mensajes_fotos'))
select e.firma, x.problema
  from esperadas e
  cross join lateral (select to_regprocedure(e.firma) as oid) p
  cross join lateral (values
    (case when p.oid is null then 'falta' end),
    (case when has_function_privilege('anon', p.oid, 'execute') then 'anon la ejecuta' end),
    (case when has_function_privilege('authenticated', p.oid, 'execute') <> e.panel
          then case when e.panel then 'authenticated ya no la ejecuta' else 'authenticated la ejecuta' end end),
    (case when has_function_privilege('service_role', p.oid, 'execute') <> e.servidor
          then case when e.servidor then 'service_role ya no la ejecuta' else 'service_role la ejecuta' end end)
  ) as x(problema)
 where x.problema is not null
union all
select t.firma, x.problema
  from tablas t
  cross join lateral (select to_regclass(t.firma) as oid) r
  cross join lateral (values
    (case when r.oid is null then 'falta' end),
    (case when has_table_privilege('anon', r.oid, 'select,insert,update,delete,truncate,references,trigger')
          then 'anon tiene permisos' end),
    (case when not has_table_privilege('authenticated', r.oid, 'select') then 'authenticated ya no la lee' end),
    (case when has_table_privilege('authenticated', r.oid, 'insert,update,delete,truncate,references,trigger')
          then 'authenticated escribe' end),
    (case when has_table_privilege('service_role', r.oid, 'select,insert,update,delete,truncate,references,trigger')
          then 'service_role tiene permisos' end)
  ) as x(problema)
 where x.problema is not null
 order by 1, 2;
```

**3. Huella por función.** El md5 del cuerpo de cada función, el mismo que da el archivo de la 0053, y sus atributos (como en la §0045): las 23 nuevas y las cuatro redefinidas, 27 renglones. Vale justo después de la 0053: una migración posterior que redefina alguna de estas funciones lo dice en su sección (la 0054 redefine cinco de antes, ninguna de estas). Esperado: **ninguna fila**.

```sql
with esperadas(firma, md5, atributos) as (values
  ('public._chat_conversacion_clienta(text,text,uuid,boolean)', '45b4611b210625f1cfc1cf6e3fcf906c', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_numero text, p_token text, p_auth_uid uuid, p_crear boolean'),
  ('public._chat_crear_conversacion(uuid,uuid)', 'aaef680ade5adc147e105afab05b93fa', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=uuid argumentos=p_cliente_id uuid, p_pedido_id uuid'),
  ('public._chat_fotos_vivas(uuid)', 'e41cd52fcec3b44c2c2f4ac8b4b99768', 'definer stable search_path="" lenguaje=sql strict=false devuelve=integer argumentos=p_conversacion_id uuid'),
  ('public._chat_registrar_mensaje(uuid,text,uuid,uuid,uuid,text,uuid[],bigint)', '58cf28446fb9698adb8c68d84ab08fa3', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_conversacion_id uuid, p_autor text, p_personal_id uuid, p_acceso_id uuid, p_pedido_id uuid, p_texto text, p_fotos uuid[], p_visto_hasta bigint'),
  ('public._chat_sin_leer_desde(uuid,text,bigint)', 'b4abba928e93c432ed08e8fb1a818bad', 'definer stable search_path="" lenguaje=sql strict=false devuelve=timestamp with time zone argumentos=p_conversacion_id uuid, p_autor text, p_leido_hasta bigint'),
  ('public._chat_texto(text)', 'ce4cae5fffec63cf19cf03b72a0a8154', 'invoker immutable search_path="" lenguaje=sql strict=false devuelve=text argumentos=p_texto text'),
  ('public._mensajes_inmutables()', 'e67b320335f930f3ab68eff75a824665', 'invoker volatile search_path="" lenguaje=plpgsql strict=false devuelve=trigger argumentos='),
  ('public._premisa_aviso(public.avisos)', '2ade13d7238f24f329e7307dea9c9590', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=boolean argumentos=p_aviso avisos'),
  ('public._render_aviso(public.avisos)', '3f63738effe8bbef619887203c81060f', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_aviso avisos'),
  ('public.abrir_conversacion_panel(uuid,uuid)', '0c074b4d1ceecf499077b609918396ad', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=uuid argumentos=p_cliente_id uuid, p_pedido_id uuid'),
  ('public.autorizar_foto_clienta(text,text,uuid,text,integer)', 'a651b6b3f758ed80908a207f24b0ef8d', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_numero text, p_token text, p_auth_uid uuid, p_mime text, p_tamano integer'),
  ('public.autorizar_foto_panel(uuid,text,integer)', 'ec8213ace95de26b3df56c9ac8997bb5', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=text argumentos=p_conversacion_id uuid, p_mime text, p_tamano integer'),
  ('public.bandeja_mensajes_panel(text,text,integer)', '31a593901d1554db5e8d5d5035883fe4', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_filtro text DEFAULT ''todas''::text, p_q text DEFAULT NULL::text, p_pagina integer DEFAULT 1'),
  ('public.conversacion_panel(uuid,bigint,bigint)', '310842149b09ba93eaa0698d86b8ab4f', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_id uuid, p_desde_id bigint DEFAULT NULL::bigint, p_antes_id bigint DEFAULT NULL::bigint'),
  ('public.enviar_mensaje_clienta(text,text,uuid,text,text,uuid[],bigint)', '6e1e3918bd67c53adf8a4ca2ed3c7b3b', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_numero text, p_token text, p_auth_uid uuid, p_pedido_numero text, p_texto text, p_fotos uuid[], p_visto_hasta bigint'),
  ('public.enviar_mensaje_panel(uuid,uuid,text,uuid[],bigint)', '094da830204f07d35c70d6901e7e366f', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=bigint argumentos=p_conversacion_id uuid, p_pedido_id uuid, p_texto text, p_fotos uuid[], p_visto_hasta bigint'),
  ('public.foto_clienta(text,text,uuid,uuid)', '5907307ac6e4112eca58d2259237e137', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_numero text, p_token text, p_auth_uid uuid, p_foto_id uuid'),
  ('public.fotos_mensajes_por_borrar(integer)', '21733f64bc7e928c404429075f52c3a6', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_tope integer DEFAULT 1000'),
  ('public.mantenimiento_diario()', '0217667a118a3bd3ba1387d090937340', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos='),
  ('public.marcar_leida_clienta(text,text,uuid,bigint)', '306f97c8b75d8a2869e3e89d0e4dc08b', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_numero text, p_token text, p_auth_uid uuid, p_hasta_id bigint'),
  ('public.marcar_leida_panel(uuid,bigint)', 'edde2e0d49710f88d45e50a12e3be172', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=void argumentos=p_conversacion_id uuid, p_hasta_id bigint'),
  ('public.mensajes_clienta(text,text,uuid,bigint,bigint)', '560cdddd9937e304552cfe2af9b943c5', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_numero text, p_token text, p_auth_uid uuid, p_desde_id bigint DEFAULT NULL::bigint, p_antes_id bigint DEFAULT NULL::bigint'),
  ('public.mensajes_de_pedido_panel(uuid,integer)', 'c965b21aa5d6af318854c0793855e7fe', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_limite integer DEFAULT 5'),
  ('public.registrar_foto_clienta(text,text,uuid,text,text)', '43ef2bd7ef0e10fc85eb4d3f675b5b83', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_numero text, p_token text, p_auth_uid uuid, p_ruta text, p_sha256 text'),
  ('public.registrar_foto_panel(uuid,text,text)', '242dbabfb039fa8ee6d7fa080fddb1e0', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=uuid argumentos=p_conversacion_id uuid, p_ruta text, p_sha256 text'),
  ('public.resolver_conversacion_panel(uuid)', 'c1fa1c177cec1397e65222f78db4eb12', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=void argumentos=p_conversacion_id uuid'),
  ('public.tareas_hoy()', 'f1d630794bb76ca066f8b33dcc664f86', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=')
), reales as (
  select e.*, p.oid, md5(p.prosrc) as md5_real,
         concat_ws(' ', case when p.prosecdef then 'definer' else 'invoker' end,
                   case p.provolatile when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                   array_to_string(p.proconfig, ' '),
                   'lenguaje=' || (select l.lanname from pg_language l where l.oid = p.prolang),
                   'strict=' || p.proisstrict::text,
                   'devuelve=' || pg_get_function_result(p.oid),
                   'argumentos=' || pg_get_function_arguments(p.oid)) as atributos_reales
    from esperadas e
    left join pg_proc p on p.oid = to_regprocedure(e.firma)
)
select firma, case when oid is null then 'falta'
                   when md5_real <> md5 then 'otra definición'
                   else 'otros atributos: ' || atributos_reales end as problema
  from reales
 where oid is null or md5_real <> md5 or atributos_reales <> atributos
 order by 1;
```

**4. Nada se encendió.** Esperado: `36|f`.

```sql
select public.version_esquema() as version_esquema,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida;
```

**5. La tienda web responde.** Después de fusionar y del despliegue de Vercel, `/api/health` está en `ok` (lo revisa `chat.sh`). Las clientas no ven el chat hasta la Etapa B: la tienda sigue apagada.

A mano, con la sesión de la administradora (hoy `/api/health` no toca nada del chat y el contador del menú se traga el error):

- «Mensajes» abre la bandeja vacía y sin error;
- el detalle de un pedido muestra «Mensajes de este pedido» sin error;
- Reembolsos → «Devoluciones» carga.

### Reversa

**Orden:** primero se revierte el código, si ya se fusionó (Revert del PR y esperar a Vercel), después la 0054 y al final la 0053. Si solo se revierte la base con el código nuevo publicado, pasa lo de «Los dos órdenes» de arriba (se cae el respaldo diario y Sentry se llena; el panel no se cae).

- La corre `chat.sh reversa` (o `aplicar-0053.sh reversa`), después de la de la 0054.
- **Se niega con la 0054 puesta:** «Primero la reversa de la 0054».
- Descarta los avisos del chat que no han salido (`ultimo_error = 'reversa_0053'`), devuelve las cuatro funciones a su versión de antes (copia literal, con sus permisos) y quita las 22 funciones nuevas.
- **Las tablas, sus políticas y el depósito se quedan si tienen algo, sin error** (como el depósito `devoluciones` en la reversa de la 0048); si están vacíos, se quitan. Si se quedan las tablas, se queda también `_mensajes_inmutables`: su disparador depende de ella. Si se quedan fotos en `mensajes`, la reversa no las borra, pero el respaldo diario del código revertido ya no las copia.
- Si se quedan datos, los mensajes y las fotos ya no se borran solos (la reversa devuelve el `mantenimiento_diario` de la 0046 y el código revertido quita el borrado de fotos del cron): antes de 12 meses hay que volver a aplicar la 0053 o borrarlos; avísale a Claude.
- Para volver a aplicarla, la previa d sale con filas: avísale a Claude.
- La reversa de un depósito nunca se ha corrido en producción. Si `storage` la rechaza, la transacción no cambia nada; si el depósito vacío se queda, la iii lo dice.
- Es re-ejecutable.

**Previas de la reversa (solo lectura).**

**i) Lo que hay en el chat.** Informativa: con la tienda apagada desde siempre, todo en `0`. Si hay algo, la reversa deja las tablas y el depósito (la iii lo confirma).

```sql
select (select count(*) from public.conversaciones) as conversaciones,
       (select count(*) from public.mensajes) as mensajes,
       (select count(*) from public.mensajes_fotos) as fotos,
       (select count(*) from storage.objects where bucket_id = 'mensajes') as fotos_en_el_deposito,
       (select count(*) from public.avisos
         where tipo in ('tienda_mensaje_nuevo', 'te_contestamos')
           and enviado_en is null and descartado_en is null) as avisos_pendientes;
```

**Verificación tras la reversa.**

**i) Las funciones nuevas ya no están.** Esperado: **ninguna fila**; cada fila es una que sigue.

```sql
select 'función ' || f as sigue from unnest(array[
  'public._chat_texto(text)',
  'public._chat_crear_conversacion(uuid,uuid)',
  'public._chat_conversacion_clienta(text,text,uuid,boolean)',
  'public._chat_fotos_vivas(uuid)',
  'public._chat_sin_leer_desde(uuid,text,bigint)',
  'public._chat_registrar_mensaje(uuid,text,uuid,uuid,uuid,text,uuid[],bigint)',
  'public.mensajes_clienta(text,text,uuid,bigint,bigint)',
  'public.enviar_mensaje_clienta(text,text,uuid,text,text,uuid[],bigint)',
  'public.autorizar_foto_clienta(text,text,uuid,text,integer)',
  'public.registrar_foto_clienta(text,text,uuid,text,text)',
  'public.marcar_leida_clienta(text,text,uuid,bigint)',
  'public.foto_clienta(text,text,uuid,uuid)',
  'public.bandeja_mensajes_panel(text,text,integer)',
  'public.conversacion_panel(uuid,bigint,bigint)',
  'public.enviar_mensaje_panel(uuid,uuid,text,uuid[],bigint)',
  'public.abrir_conversacion_panel(uuid,uuid)',
  'public.marcar_leida_panel(uuid,bigint)',
  'public.resolver_conversacion_panel(uuid)',
  'public.autorizar_foto_panel(uuid,text,integer)',
  'public.registrar_foto_panel(uuid,text,text)',
  'public.mensajes_de_pedido_panel(uuid,integer)',
  'public.fotos_mensajes_por_borrar(integer)'
]) as f where to_regprocedure(f) is not null
 order by 1;
```

**ii) Las cuatro funciones, como antes de la 0053.** Esperado: **ninguna fila** (el md5 sin espacios de la previa c).

```sql
with esperadas(firma, md5) as (values
  ('public._premisa_aviso(public.avisos)', '71de5b6d6e43ef6949cae24dd72c83eb'),
  ('public._render_aviso(public.avisos)', '9287fed1c912a7884601615492487cd3'),
  ('public.mantenimiento_diario()', 'e2e83a3b5ef061e34780c5274ede49d3'),
  ('public.tareas_hoy()', '6102b5d2ad183b1e9c734ddd07b33df4')
)
select e.firma, case when p.oid is null then 'falta' else 'otra definición' end as problema
  from esperadas e
  left join pg_proc p on p.oid = to_regprocedure(e.firma)
 where p.oid is null or md5(regexp_replace(p.prosrc, '[ \t\n\r]+', '', 'g')) <> e.md5
 order by 1;
```

**iii) Lo que se quedó porque tenía datos.** Informativa. Sin datos sale `f|f|0|f|f`. Con datos, las tablas y `_mensajes_inmutables` en `t`; el depósito y su política, en `t` si tenía fotos.

```sql
select to_regclass('public.conversaciones') is not null as quedan_las_tablas,
       exists (select 1 from storage.buckets where id = 'mensajes') as queda_el_deposito,
       (select count(*) from storage.objects where bucket_id = 'mensajes') as fotos_en_el_deposito,
       exists (select 1 from pg_policies
                where schemaname = 'storage' and tablename = 'objects'
                  and policyname = 'mensajes_select_personal') as queda_su_politica,
       to_regprocedure('public._mensajes_inmutables()') is not null as queda_mensajes_inmutables;
```

### Ensayo en local

Pila local saskesita (BD 54332), con la 0053 en `saskesita/supabase/migrations/`:

- La 0053 dos veces con `psql -v ON_ERROR_STOP=1`, `reversa-0053.sql` dos veces y la 0053 dos veces más, sin errores.
- `tests/integracion/guarda-0053.test.ts`: la guarda deja pasar la pila y se detiene sin la 0052, sin lo que usa y con otra versión de cualquiera de las cuatro que redefine; con `PRUEBA_ENCENDIDO=1`, la 0053 completa dos veces seguidas.
- `tests/integracion/reversa-0053.test.ts`, en una transacción que se deshace: reversa → H0 dos veces, 0053 → H1 dos veces, reversa → H0, con el chat vaciado; con datos se quedan las tablas, sus políticas y `_mensajes_inmutables`; los avisos pendientes del chat se descartan; con la 0054 puesta se niega.
- `tests/integracion/runbook-0053.test.ts` corre aquí las previas a a e, la verificación 1 a 4 y las lecturas de la reversa tal como están escritas; la 1 ve lo que falta, la 2 un permiso de más y la 3 otra definición u otros atributos; la b da `0052` con el historial como el de producción; la huella de la 3 es la del archivo de la 0053 y la c, la de las cuatro funciones de antes.
- `tests/integracion/chat.test.ts`, `chat-avisos.test.ts`, `chat-conservacion.test.ts`, `mantenimiento-purgas.test.ts`, `tareas-hoy*.test.ts` y `tests/rls/chat.test.ts`: lo que hace cada función, sus avisos, el borrado y «Hoy».
- `aplicar-0053.sh` y `chat.sh` se ensayan con `DESTINO=local` y gh y curl falsos (`.superpowers/scripts/pruebas/probar-aplicar-0053.sh` y `probar-chat.sh`, diseño 16.9).

### Textos nuevos para el abogado

Las referencias son del documento legal `docs/legal/2026-12-16-textos-legales-para-abogado.md` (rama `docs/plano-reorganizacion`, aa5d8a0). Todo esto se publica antes de encender.

**Aviso de privacidad, texto propuesto:**
- **«2. Qué datos usamos»** (`:675`), después de «Para el boletín» (`:686`), un renglón nuevo:
  > - **Para los mensajes con la tienda:** lo que nos escribes y las fotos que nos mandas en «Mi cuenta → Mensajes» o en «Mi pedido», la fecha y hora de cada mensaje, el pedido del que hablas y si ya leímos tus mensajes o tú los nuestros. Los lee el personal de la tienda que atiende pedidos. No nos mandes por ahí contraseñas, datos de tarjetas ni tu CLABE.
- **«3. Para qué usamos tus datos»** (`:693`), el renglón de `:705` pasa a decir:
  > - Atender tus dudas, aclaraciones y reclamaciones por los mensajes de «Mi cuenta» o «Mi pedido», por correo o por WhatsApp, y avisarte por correo cuando tengas un mensaje nuestro (ese correo no trae el mensaje).
- **«4. Con quién compartimos tus datos»** (`:716`), Supabase (`:729`):
  > base de datos, cuentas y archivos privados (comprobantes y fotos de los mensajes).
- **«5. Cuánto tiempo guardamos tus datos»** (`:742`), después de «Registro de los correos que te mandamos» (`:748`):
  > - **Mensajes con la tienda y sus fotos:** cada mensaje se borra solo, con sus fotos, 12 meses después de enviarse, aunque la conversación siga. Si eliges una foto y no la mandas, se borra en menos de 3 días. Si pides cancelar tu cuenta, se borran los mensajes de tu cuenta; los de pedidos que hiciste sin cuenta se borran 12 meses después de enviarse. Si un mensaje tuyo sirvió para registrar algo de tu pedido (una cancelación, una devolución o reclamación, el envío de tus piezas en existencia o que nos escribiste a tiempo para pagar), copiamos su texto, su fecha y hora y su número al historial de ese pedido, que guardamos el mismo tiempo que tus pedidos. [SOLO SI SE ACTIVAN LAS COPIAS DE SEGURIDAD CON DATOS: Las copias de seguridad los guardan hasta 90 días más.]

  «Menos de 3 días»: la fila se borra entre 24 y 48 h después de autorizar la foto (6.1), y el archivo con el cron siguiente de las 07:00 UTC; el peor caso es de unas 68 h. «Si pides cancelar tu cuenta» sigue al renglón de la cuenta (`:749`): la tienda web no tiene un botón para borrarla (sección 12). Con la cuenta se va solo su conversación (`conversaciones.cliente_id`, `on delete cascade`). Los pedidos hechos sin cuenta no son de la cuenta (`pedidos.cliente_id` vacío, 4.2), así que su conversación sigue con su enlace y se borra mensaje por mensaje, a los 12 meses.

  «Copiamos su texto»: es la nota que llena `notaDeMensaje` (7.4). La guardan las constancias de cancelación y de devolución (17.3), la bitácora `PEDIR_ENVIO_EXISTENCIA` de «que le manden lo de existencia» (17.1) y la bitácora `CLIENTA_ESCRIBIO` de «Me escribió a tiempo» (`0047_pagos_comprobantes.sql:284-286`; 17.4). El número es el `mensaje_id`: va en la constancia o, en «Me escribió a tiempo», dentro de la nota («n.º 123»).
- **Aviso simplificado junto a la caja:** `src/components/legal/AvisoSimplificado.tsx:16-17` (`TEXTOS.mensajes`, ya en el código desde la parte 3 del chat) suma `mensajes`:
  > Tus mensajes y fotos solo los ve la tienda; los usamos para atenderte y cada uno se borra 12 meses después de enviarse, como explica nuestro

**Términos y políticas que nombran WhatsApp como canal después de comprar.**
- **T&C que lo nombran:** 4.1 (`:108`), 4.5 (`:116`), 5.3 (`:139`, se queda: la entrega se coordina por WhatsApp), 5.4 (`:141`), 6.14 (`:195`), 6.15 (`:197`), 8.2 (`:215`), 8.4 (`:222`, `:224`), 9.4 (`:245`), 10.1 (`:249`), 10.3 (`:253`), 12.4 (`:287`), 13.2 (`:295`), 14.2 (`:305`) y 14.4 (`:309`). La 12.2 (`:283`), la 12.3 (`:285`) y la 15.1 (`:317`) no lo nombran.
- **Textos propuestos** (decisiones 15 y 18):
  - **T&C 4.5** (`:116`): «…escríbenos un mensaje, por WhatsApp o por correo antes de que venza tu plazo. Si nos escribiste a tiempo, …». Un mensaje del chat a tiempo cuenta como «nos escribiste a tiempo»; la marca sigue manual (17.4).
  - **T&C 6.14** (`:195`): «También puedes pedirlo con un mensaje, por correo o por WhatsApp.».
  - **T&C 8.2** (`:215`): «…o escríbenos con un mensaje en «Mi cuenta → Mensajes» o en «Mi pedido», por correo a […] o por WhatsApp al […]…». Suma: «Si nos escribes un mensaje en la tienda web, tu aviso cuenta desde la fecha y hora en que lo mandaste.». Las dos «escríbenos por WhatsApp o correo» pasan a «escríbenos un mensaje, por WhatsApp o por correo». También el texto de «Mi pedido» en `por_validar` (17.7).
  - **T&C 8.4** (`:224`): «…desde que nos avisas en «Mi pedido», con un mensaje, por correo o por WhatsApp.». El renglón de `:222` (entrega en persona acordada por WhatsApp) se queda.
  - **T&C 10.1** (`:249`) y **política 6.1** (`:406`): suman «No nos mandes tu CLABE en los mensajes de la tienda web.» (17.3).
  - **T&C 13.2** (`:295`) y **política 4.2** (`:390`): «avísanos con un mensaje en la tienda web, por correo o por WhatsApp…». El chat acepta fotos, no video.
  - **T&C 14.4** (`:309`), en lugar de su texto de hoy:
    > Un mensaje nuestro por WhatsApp o por los mensajes de la tienda web no arranca ningún plazo para ti: tus plazos siempre cuentan desde nuestro correo (cláusula 14.2). Tus mensajes sí cuentan como aviso: la fecha y hora de tu mensaje es la de tu aviso o tu solicitud.
  - **Política 1.2** (`:350`): el mismo cambio que la T&C 8.2. La **1.4** (`:354`) acuerda por WhatsApp la entrega en persona: se queda, salvo que el abogado diga otra cosa.
  - **Política 3.3** (`:384`) y **T&C 9.4** (`:245`), la bonificación: «Pídela con un mensaje desde «Mi pedido», por correo o por WhatsApp: …». Los correos la copian sin parafrasear (13.3, filas 10 y 11; `componer.ts:334`, `dinero.ts:102`, `src/lib/legales/politica-fase3.ts:76`): no cambian hasta su versión (R12).
  - **T&C 4.1** (`:108`): «…Paga solo a esa cuenta: nunca te pediremos por teléfono, por WhatsApp ni por los mensajes de la tienda web que pagues a otra.». Ahora la tienda puede escribirle primero por el chat (5.5), y el aviso contra fraudes lo nombra.
  - **T&C 6.15** (`:197`): «Si nos lo pides con un mensaje o por WhatsApp, podemos guardar tu pedido pagado hasta 2 semanas…». Es una petición de la clienta después de comprar, como la 6.14.
  - **Se quedan con WhatsApp**, cada una por su razón:
    - **5.4** (`:141`, «Si recoge otra persona, avísanos antes por WhatsApp con su nombre»): es parte de la entrega en persona, que se coordina por WhatsApp (5.3);
    - **10.3** (`:253`, si no le llega el código del reembolso): la CLABE no entra por mensaje (17.3), y `registrar_eleccion_compensacion` sigue solo por WhatsApp (sección 19);
    - **12.4** (`:287`): es para quien perdió su enlace o ya le venció, y sin acceso no hay chat;
    - **14.2** (`:305`): es la tienda buscándola porque su correo rebotó, y el aviso del chat también va a ese correo.
- **Política de cancelaciones y devoluciones:** además, 6.3 (`:410`) y el contacto (`:434`) se quedan.
- **Ficha de preventa:**
  - **3.2** (`:472`), propuesta: «…te escribimos por correo y eliges en «Mi pedido»; también puedes escribirnos con un mensaje en «Mi pedido», a [CORREO DE CONTACTO] o por WhatsApp…». Es una petición de después de comprar (decisión 18).
  - **3.6** (`:503`), «Todos los avisos llevan número de pedido, botón «Ver mi pedido», horario de atención y WhatsApp». Son dos preguntas, con su propia respuesta:
    - ¿Se ajusta el texto? Sí. Los correos que invitan a escribir llevan «Escribir un mensaje» (13.3), y el aviso de un mensaje de la tienda («Saskesita te contestó») lleva «Leer la respuesta» y no trae WhatsApp (sección 9). Propuesta: «Los avisos de tu pedido llevan su número, un botón para abrirlo o para escribirnos, el horario de atención y WhatsApp; el aviso de que tienes un mensaje nuestro no trae WhatsApp.».
    - ¿El pie sigue diciendo «WhatsApp»? Sí: es un dato de contacto, no una invitación a escribir (13.3, «El pie»).
- **Checkout:** 4.1 (`:528`, `:530`): se queda (antes de comprar).
- **Correos de después de la compra (decisión 18, 13.3):** los que invitaban a escribir por WhatsApp ahora dicen «escríbenos un mensaje». Van al abogado:
  - «Tercer rechazo» (§4.6, `:589`) y la T&C 4.5 (`:116`);
  - los textos nuevos, nacidos en el código: `pago.ts:233, 242, 248, 307, 346, 378`, `dinero.ts:273` y `REGRESO_SIN_COSTO` (`src/lib/legales/textos-checkout.ts:58`);
  - la bonificación (arriba);
  - se quedan con WhatsApp: `pago.ts:56, 316` (T&C 5.3; §4.6 «Contra entrega», `:591`), `dinero.ts:360` (efectivo), `dinero.ts:216` (T&C 8.4, literal), `seguridad.ts:33, 57` (alertas) y el pie (`componer.ts:402`; ficha 3.6, `:503`).
  - **Los correos del chat y las filas de 13.3 (P5)**, del plan de la parte 5 (`docs/superpowers/plans/2026-12-28-chat-parte5-correos-limpieza.md`, «Textos nuevos para el abogado»), tal cual:

    **Los correos del chat** (T2; tabla «Los textos de los correos»):
    - `te_contestamos` de invitada. Asunto: «Saskesita te contestó». Párrafo: «Tienes una respuesta de Saskesita sobre tu pedido {número}. Por seguridad, el mensaje no viene en este correo: léelo en «Mi pedido».». Botón: «Leer la respuesta».
    - `te_contestamos` de cuenta (D36). Asunto: «Saskesita te contestó». Párrafo: «Tienes una respuesta de Saskesita. Por seguridad, el mensaje no viene en este correo: léelo en Mi cuenta → Mensajes.». Botón: «Leer la respuesta».
    - `te_contestamos` cuando la tienda escribió primero (opción 1, aprobada el 2026-12-28), de invitada. Asunto: «Saskesita te escribió». Párrafo: «Tienes un mensaje de Saskesita sobre tu pedido {número}. Por seguridad, el mensaje no viene en este correo: léelo en «Mi pedido».». Botón: «Leer el mensaje».
    - Lo mismo, de cuenta. Asunto: «Saskesita te escribió». Párrafo: «Tienes un mensaje de Saskesita. Por seguridad, el mensaje no viene en este correo: léelo en Mi cuenta → Mensajes.». Botón: «Leer el mensaje».
    - `tienda_mensaje_nuevo` (lo lee la tienda, no la clienta; va para que el abogado vea que tampoco lleva el texto ni las fotos). Asunto: «Tienes un mensaje nuevo de {nombre}» (sin nombre, «… de una clienta»; con pedido, «… (pedido {número})»). Párrafo: «{nombre o «Una clienta»} te escribió en la tienda web y nadie lo ha leído desde hace 15 minutos. Por seguridad, el mensaje no viene en este correo.». Botón: «Abrir en el panel».
    - En los cuatro de la clienta, el pie no lleva la línea de WhatsApp (`tienda.whatsapp` nulo, diseño 9).

    **Las filas de 13.3 que cambia esta parte** (T3):
    - Fila 2 (`pago.ts`, `comprobante_rechazado` de la preventa cancelada): «Tu preventa ya se canceló porque su saldo no se liquidó a tiempo. Si sí nos transferiste ese saldo, escríbenos un mensaje con una captura de tu comprobante: te devolvemos tu dinero.»
    - Fila 3 (`pago.ts`, `comprobante_rechazado` con el pedido ya cancelado y sin ventana: pasaron los 7 días): «Si sí nos transferiste, escríbenos un mensaje con una captura de tu comprobante: te devolvemos tu dinero.»
    - Fila 5 (`pago.ts`, `plazo_extendido` con plazo nuevo de la preventa, cuando ya no puede subir): «Ya no puedes subir comprobantes desde el sitio: escríbenos un mensaje con una captura de tu comprobante antes del {fecha y hora}.» Sin fecha: «… antes de la fecha que ves en «Mi pedido».».
    - Fila 7 (`pago.ts`, `cancelado_plazo` de transferencia con `tardio` y sin intentos): «¿Ya habías transferido? Escríbenos un mensaje con una captura de tu comprobante antes del {fecha y hora}: {lo que sigue}»
    - Fila 9 (`dinero.ts`): «Si ya nos mandaste tus piezas, te escribimos para regresártelas sin costo para ti.»
    - El tercer rechazo sin fecha (`pago.ts`, `tercerRechazo`, en `recordatorio_pago` con `sin_subida` y en `comprobante_rechazado` sin poder subir; el texto con fecha es de P3·T8): «Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje antes de la fecha que ves en «Mi pedido»; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.».
    - `comprobante_rechazado` sin fecha, cuando todavía puede subir (`pago.ts`, «Sube otro» y `subeElResto`; con fecha no cambian): «No pudimos aceptar tu comprobante: {motivo} Sube otro antes de la fecha que ves en «Mi pedido». {intentos}» y, con dinero de menos, «Recibimos {monto}; faltan {faltante}. Sube el comprobante del resto antes de la fecha que ves en «Mi pedido». {intentos}».
    - El botón nuevo de las cinco ramas de 13.3: «Escribir un mensaje». Abre la conversación del pedido (la invitada, en «Mi pedido» por su enlace privado; la de cuenta, en «Mi cuenta → Mensajes»).

    **Lo que se quita** (T4, fila 19): `correoConfirmacionPedido` y su «Escríbenos por WhatsApp…». No se mandaba a nadie (no tiene quien lo llame); se borra para que la lista del abogado no lo cuente.

  Las líneas de `pago.ts`, `dinero.ts`, `componer.ts`, `seguridad.ts` y `textos-checkout.ts` de esta sección son las de la rama `feat/chat` al cerrar la parte 5 del chat; si el código se mueve, búscalas por el texto citado.
- **Los textos de «Mi pedido», la caja de mensajes y «Mi cuenta → Mensajes» (P3)**, del plan de la parte 3 (`docs/superpowers/plans/2026-12-28-chat-parte3-clienta.md`, «Textos nuevos para el abogado»), tal cual:
  - **1.** `AvisoSimplificado`, contexto `mensajes` (junto a la caja): «Tus mensajes y fotos solo los ve la tienda; los usamos para atenderte y cada uno se borra 12 meses después de enviarse, como explica nuestro Aviso de privacidad.» Por qué va: Aviso simplificado (diseño 18).
  - **2.** `CajaMensaje`, lado de la clienta: «¿Es tu comprobante de pago? Súbelo en «Subir comprobante» de tu pedido. Solo si el sitio ya no te deja, mándanos aquí una captura y lo revisamos.» Por qué va: Toca la T&C 4.5 (cómo se manda un comprobante).
  - **3.** `CajaMensaje`, lado de la clienta: «No mandes aquí tu CLABE: tu cuenta para un reembolso va en «Mi pedido», con un código a tu correo.» Por qué va: T&C 10.1 y política 6.1 (17.3).
  - **4.** «Mi pedido» (`LoQueSigue.tsx:435`) y correo `tercerRechazo` (`pago.ts:116`): «Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje antes del {fecha}; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.» Sin fecha, el correo dice «… Escríbenos un mensaje antes de la fecha que ves en «Mi pedido»; …»: la forma sin fecha está arriba, en la lista de P5. Por qué va: §4.6 «Tercer rechazo» (`:589`) y T&C 4.5 (`:116`); 13.3, fila 1.
  - **5.** «Mi pedido» (`LoQueSigue.tsx:433`): «Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje.» Por qué va: T&C 4.5; 13.2.
  - **6.** «Mi pedido» (`LoQueSigue.tsx:426`) y correo `comprobante_rechazado` (`pago.ts:248`): «Si ya nos habías transferido, escríbenos un mensaje antes del {fecha} con una captura de tu comprobante: {lo que sigue}» Por qué va: T&C 4.5; 13.3, fila 4.
  - **7.** «Mi pedido» (`LoQueSigue.tsx:226`) y correo `cancelado_plazo` de contra entrega (`pago.ts:346`): «Si se te pasó, escríbenos un mensaje antes del {fecha}: si las piezas siguen disponibles, coordinamos la entrega.» Por qué va: T&C 5.5 (`:143`); 13.3, fila 6.
  - **8.** «Mi pedido» (`CancelarCompra`, `por_validar`): «Si ya te enviamos lo de existencia, en línea solo puedes cancelar la preventa; mientras revisamos un comprobante, escríbenos un mensaje.» Por qué va: T&C 8.2 (17.7).
  - **9.** `REGRESO_SIN_COSTO` («Mi pedido» y correo `devolucion_rechazada`): «Te escribimos para regresarte tus piezas sin costo para ti.» Por qué va: 13.3, fila 8.
  - **10.** «Mi pedido» (`LoQueSigue.tsx:49`): «No pudimos aceptar tu pago. Escríbenos un mensaje y lo resolvemos contigo.» Por qué va: 13.2 (mismo sentido que hoy, otro canal).
  - **11.** «Mi pedido» (`LoQueSigue.tsx:502`): «Pídenos los datos bancarios con un mensaje para completar tu pago.» Por qué va: 13.2 (T&C 4.1: a qué cuenta se paga).
  - **12.** `codigos.ts` (5.7): `LIMITE_COMPROBANTES`: «Ya no puedes subir más comprobantes desde el sitio. Escríbenos y lo resolvemos contigo.»; `CUOTA_DIARIA`: «Por ahora no podemos recibir archivos. Escríbenos y lo resolvemos contigo.»; `SOLO_PREVENTA_CANCELABLE`: «En línea puedes cancelar todo el pedido o solo la preventa. Para otras piezas, escríbenos.»; `FUERA_DE_PLAZO`: «El plazo para hacer esto ya terminó. Escríbenos y lo revisamos.» Por qué va: T&C 4.5, 8.2 y 8.3 (sin canal).
  - **13.** «Mi cuenta → Mensajes» con la tienda apagada: «Muy pronto podrás escribirnos aquí. Mientras, escríbenos por WhatsApp.» Por qué va: No cambia un derecho; se lista porque es texto nuevo a la vista.

  Los renglones 4, 6 y 7 son las frases de sus correos, letra por letra: si el abogado cambia una, cambia en los dos lugares (y en `lo-que-sigue-pago.test.ts`, que compara el correo con «Mi pedido»).
- **En el código**, los textos que esperan la versión del abogado viven en:
  - `src/lib/legales/ayuda-fase3.ts:34, 42, 50, 54, 58, 66`;
  - `src/lib/legales/politica-fase3.ts:61, 63, 76, 79, 87, 89, 102`;
  - `src/app/(tienda)/ayuda/page.tsx:61, 165`;
  - `src/app/(tienda)/legal/devoluciones/page.tsx:87-88, 150-159`.
  Este diseño no los cambia. Sí cambia ya los de 13.2 y 13.3 (incluido `REGRESO_SIN_COSTO`), que el abogado revisa antes de encender.

**Preguntas:**
- **El enlace es portador** (T&C 12.3, `:285`) y cancelar en línea con él pide un código (T&C 8.2). ¿Un mensaje mandado con el enlace, sin código, vale como aviso de cancelación o de devolución? La propuesta es que sí, como hoy un WhatsApp desde el teléfono del pedido; la clienta recibe «Cancelaste tu compra» en su correo.
- ¿Bastan 12 meses contados desde que se envió cada mensaje? El texto y la hora del mensaje que sirvió de constancia quedan copiados en el historial del pedido (17.3), pero las fotos de una pieza dañada se borran a los 12 meses aunque la reclamación o la devolución sigan abiertas. ¿Hay que guardar más tiempo los mensajes y las fotos de un pedido con reclamación abierta?
- ¿Las fotos del chat necesitan una casilla de consentimiento, como se pregunta para los comprobantes (pregunta 35 del documento legal)?

---

## §0054 · El mensaje como constancia

Archivos: `saskesita/supabase/migrations/0054_constancia_chat.sql` y su reversa, `saskesita/supabase/reversa/reversa-0054.sql`. Diseño: `docs/superpowers/specs/2026-12-24-chat-tienda-design.md`, secciones 16.7, 16.11 y 17.

### Qué hace

- **El mensaje de la tienda web sirve de constancia.** Lo que la clienta pide hoy por correo o WhatsApp lo puede pedir con un mensaje en «Mi cuenta → Mensajes» o en «Mi pedido»: cancelar el pedido, cancelar solo la preventa, que le manden ya lo de existencia de un mixto atrasado y registrar una devolución o reclamación. La dueña elige ese mensaje en el panel y la base toma su fecha y su hora (`mensajes.creado_en`, del reloj de la base): nadie las teclea.
- **El medio viaja en el argumento de hoy:** `p_origen = 'chat:<id>'` y, en `cancelar_pedido_panel`, `p_constancia.medio = 'chat:<id>'`. **Ninguna firma cambia** (diseño 17.2): `create or replace` conserva el OID y los permisos, y el código de antes no nota nada.
- **Qué mensaje sirve** (una sola regla, `_mensajes_constancia`): es de la conversación del pedido (la de la cuenta o, si es de invitada, la del pedido), lo escribió la clienta, no está marcado con otro pedido y es del minuto de la compra en adelante. Uno que no sirve, o un `chat:…` mal formado, da `CONSTANCIA_CHAT_INVALIDA`. Con mensaje la fecha debe llegar vacía (si llega, también `CONSTANCIA_CHAT_INVALIDA`), no se pregunta por el teléfono y no aplica `AVISO_FUTURO`. La nota de 5 caracteres, los candados, los estados, los roles y los plazos siguen igual.
- **La CLABE no entra por mensaje.** Con un mensaje, `cancelar_pedido_panel` no registra un reembolso por transferencia: responde `REEMBOLSO_POR_MENSAJE` («Ofrecerle elegir», y ella pone su CLABE en «Mi pedido» con un código a su correo). Saldo a favor y Mercado Pago sí pasan. `registrar_eleccion_compensacion` no cambia: sigue solo por WhatsApp.
- **La constancia que se guarda** con mensaje: `{medio: 'chat', mensaje_id, mensaje_en, fecha (el día del mensaje en la tienda), nota}` en `cancelar_pedido_panel`; `{medio: 'chat', mensaje_id, fecha (= la hora del mensaje), nota, registrado_por}` en la preventa y en «La clienta canceló»; `{origen: 'chat', mensaje_id, avisado_en, nota, pago_id}` en la bitácora de lo de existencia; y en la devolución, `origen_aviso = 'chat'` y la columna nueva `devoluciones.mensaje_id` (sin llave foránea: el mensaje se borra a los 12 meses y la devolución se queda). Con correo o WhatsApp se guarda lo mismo de hoy.
- **`cancelar_por_clienta_panel` deja su propia fila `CANCELAR_POR_CLIENTA`** en la bitácora, con cualquier medio. Tapa un hueco de hoy: sin dinero de por medio, el medio y la nota se perdían. Repetirla no deja otra fila.

**Funciones.** Crea 3: `_mensajes_constancia(uuid)` y `_constancia_chat(uuid, text)` (internas, nadie las ejecuta) y `mensajes_para_constancia_panel(uuid, integer)` (el panel, con el rol revisado adentro). Redefine 5 con la misma firma: `cancelar_pedido_panel`, `cancelar_solo_preventa_panel`, `cancelar_por_clienta_panel` y `enviar_existencia_mixto` (de la 0049) y `registrar_devolucion_panel` (de la 0048); se repiten sus permisos y ahora nombran a `service_role`, que ya las ejecutaba. Cambia `devoluciones`: la columna `mensaje_id`, el CHECK de `origen_aviso` con `'chat'` y `devoluciones_mensaje_chat_check`. Usa sin redefinir `es_personal` (0017), `_bloquear_pedido`, `_cancelacion_clienta`, `_cancelacion_ya_hecha`, `_crear_cargo_envio_extra`, `_devolver_hasta` y `aprobar_revision`. `version_esquema()` sigue en 36.

**Los dos órdenes.**

- Con el código nuevo y el SQL viejo, la lista de mensajes da `[]`, el panel no ofrece «Por mensaje en la tienda web» y nada manda `chat:…`. Si llegara uno, la base de antes responde `MOTIVO_INVALIDO` o `CONSTANCIA_REQUERIDA`, o hace lo mismo que sin constancia: no se mueve dinero. La pestaña «Devoluciones» de Reembolsos sí lee `devoluciones.mensaje_id`: sin la 0054 se cae su lista. Por eso el SQL va primero.
- Con el SQL nuevo y el código viejo no cambia nada: las cinco aceptan lo mismo de antes y guardan la misma constancia. La única diferencia es la fila `CANCELAR_POR_CLIENTA`, que el panel viejo mostraría como «pedidos · CANCELAR_POR_CLIENTA»; con la tienda apagada y sin clientas, no pasa.

**Datos.** No hay datos que migrar. Las devoluciones de hoy cumplen los dos CHECK.

**Riesgos** (diseño 17.9):

- **Dinero.** No hay un camino nuevo para mover dinero: el mensaje solo cambia de dónde sale la fecha y qué dice la constancia. Con correo y WhatsApp lo guardado es igual, salvo la fila `CANCELAR_POR_CLIENTA` (lo prueba `reversa-0054.test.ts`). El reembolso que registra la tienda ya espera 24 h y avisa por correo, con cualquier medio.
- **Plazos.** La fecha deja de teclearse: no se puede adelantar ni equivocar. Los mensajes anteriores a la compra no salen. Un mensaje sin pedido marcado, en la conversación de una cuenta, sirve para cualquiera de sus pedidos: la dueña juzga por el texto. Si la clienta escribió primero por WhatsApp y después por mensaje, la dueña elige el medio que cuenta; WhatsApp con fecha tecleada sigue existiendo.
- **Identidad.** Con cuenta, la sesión pesa más que el teléfono. Con el enlace (invitada), pesa más o menos lo mismo que el teléfono (pregunta al abogado, abajo). Lo mitiga el correo «Cancelaste tu compra», que va al correo del pedido.
- **Huellas que ya fijó la cadena.** Después de la 0054, `aplicar-0048.sh verificar` y `aplicar-0049.sh verificar` darían «otra definición» para estas cinco. Ya están verificadas (marcas `0048-verificada` y `0049-verificada`) y sus archivos no se tocan: describen la base justo después de cada una. La huella de hoy de las cinco es la de la verificación 3 de esta sección.
- **Orden de las reversas:** la 0054 antes que la 0053 (la guarda de `reversa-0053.sql` se niega con `_constancia_chat` puesta).
- **Borrado a los 12 meses.** Una devolución puede apuntar a un mensaje que ya no existe: el panel muestra la copia de la nota y no enlaza a la conversación.

### Previas (solo lectura)

**a) Lo que la 0054 necesita.** Esperado: **ninguna fila**. Cada fila dice qué falta; si sale alguna, **detente**: falta una migración anterior (la 0017, la 0036, la 0048, la 0049 o la 0053).

```sql
select falta from (
  select f as falta from unnest(array[
    'public.es_personal(public.rol_admin[])',
    'public._bloquear_pedido(uuid)',
    'public._cancelacion_clienta(uuid,timestamptz,uuid[],jsonb)',
    'public._cancelacion_ya_hecha(uuid,uuid[])',
    'public._crear_cargo_envio_extra(uuid)',
    'public._devolver_hasta(timestamptz)',
    'public.aprobar_revision(uuid,uuid[],numeric,text,text,date)',
    'public.mensajes_de_pedido_panel(uuid,integer)'
  ]) as f where to_regprocedure(f) is null
  union all
  select t from unnest(array['public.conversaciones', 'public.mensajes', 'public.mensajes_fotos',
                             'public.devoluciones', 'public.auditoria_pedidos']) as t where to_regclass(t) is null
  union all
  select 'columna devoluciones.origen_aviso'
   where not exists (select 1 from pg_attribute
                      where attrelid = 'public.devoluciones'::regclass and attname = 'origen_aviso' and not attisdropped)
  union all
  select 'version_esquema() >= 36' where public.version_esquema() < 36
) x order by 1;
```

**b) Todavía no se aplicó.** Esperado: `true | false | 0053 | 20261003004736`.

```sql
select to_regprocedure('public._constancia_chat(uuid,text)') is null as sin_0054,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida,
       (select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}$') as ultima,
       (select max(version) from supabase_migrations.schema_migrations where version !~ '^\d{4}$') as ultima_larga;
```

Regla «max de 4 dígitos | max de las largas», como en la previa b de la §0045: si `ultima_larga` no es `20261003004736`, **detente** y avisa.

- Si sale `false | false | 0054 | 20261003004736`, la 0054 ya está aplicada: pasa a la verificación.
- Si `tienda_encendida` sale en `true`, **detente**: esta cadena se aplica con la tienda apagada.

**c) Las cinco, como las dejó la cadena.** Esperado: **ninguna fila**. Compara el md5 del cuerpo sin espacios (los de la tabla 5.6 del contrato del chat), para que una diferencia de formato de producción no dé un falso ALTO. Con la 0054 ya aplicada salen las cinco con «otra definición».

```sql
with esperadas(firma, md5) as (values
  ('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)', '9583d221807ba0f288e5b0b86502cf9b'),
  ('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])', 'c61dc7454c45d07871a436106f957beb'),
  ('public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)', '4512a74a47fad3eff620fde636c18720'),
  ('public.enviar_existencia_mixto(uuid,text,timestamptz,text)', '8d28623b8d0c7415e5ebc2a2e7b2c8d9'),
  ('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)', '47d823b12337848454409a6b8a327455')
)
select e.firma, case when p.oid is null then 'falta' else 'otra definición' end as problema
  from esperadas e
  left join pg_proc p on p.oid = to_regprocedure(e.firma)
 where p.oid is null or md5(regexp_replace(p.prosrc, '[ \t\n\r]+', '', 'g')) <> e.md5
 order by 1;
```

**d) El CHECK de `devoluciones.origen_aviso`, como lo dejó la 0036.** Esperado: `CHECK ((origen_aviso = ANY (ARRAY['mi_pedido'::text, 'correo'::text, 'whatsapp'::text]))) | false`. El nombre del CHECK es el que le puso Postgres en la 0036 (`0036_pedido_confiable.sql:293`); si sale vacío, **detente**: la 0054 lo quita por ese nombre y dejaría el viejo.

```sql
select (select pg_get_constraintdef(k.oid) from pg_constraint k
         where k.conrelid = 'public.devoluciones'::regclass
           and k.conname = 'devoluciones_origen_aviso_check') as check_origen,
       exists (select 1 from pg_attribute
                where attrelid = 'public.devoluciones'::regclass and attname = 'mensaje_id'
                  and not attisdropped) as con_mensaje_id;
```

### Aplicar

Lo hace `chat.sh` (o `aplicar-0054.sh` suelto), después de la 0053: respaldo del día, previas y `psql --single-transaction -v ON_ERROR_STOP=1` sobre la copia fijada de la 0054. Registra la versión `0054` en `supabase_migrations.schema_migrations` y termina con la verificación. Los scripts son de P7 (`.superpowers/`, fuera de git).

### Verificación (solo lectura)

**1. Lo nuevo.** Esperado: **ninguna fila**; cada fila dice qué falta.

```sql
select falta from (
  select 'función ' || f as falta from unnest(array[
    'public._mensajes_constancia(uuid)',
    'public._constancia_chat(uuid,text)',
    'public.mensajes_para_constancia_panel(uuid,integer)'
  ]) as f where to_regprocedure(f) is null
  union all
  select 'columna devoluciones.mensaje_id bigint'
   where not exists (select 1 from pg_attribute
                      where attrelid = 'public.devoluciones'::regclass and attname = 'mensaje_id'
                        and atttypid = 'bigint'::regtype and not attisdropped)
  union all
  select 'CHECK devoluciones_origen_aviso_check con chat'
   where not exists (select 1 from pg_constraint k
                      where k.conrelid = 'public.devoluciones'::regclass
                        and k.conname = 'devoluciones_origen_aviso_check' and k.convalidated
                        and pg_get_constraintdef(k.oid) like '%''chat''::text%')
  union all
  select 'CHECK devoluciones_mensaje_chat_check'
   where not exists (select 1 from pg_constraint k
                      where k.conrelid = 'public.devoluciones'::regclass
                        and k.conname = 'devoluciones_mensaje_chat_check' and k.convalidated)
  union all
  select 'comentario de devoluciones.mensaje_id'
   where coalesce(col_description('public.devoluciones'::regclass,
           (select attnum from pg_attribute
             where attrelid = 'public.devoluciones'::regclass and attname = 'mensaje_id')::int), '')
         not like 'Mensaje del chat con que la clienta la pidió%'
) x order by 1;
```

**2. Permisos.** Las internas, nadie; la lista del panel, solo `authenticated` (con la sesión del personal: el rol se revisa adentro); las cinco de dinero, `authenticated` y `service_role`, como antes. Nadie de fuera (`anon`). Esperado: **ninguna fila**. Cada fila dice qué permiso sobra o falta.

```sql
with esperadas(firma, panel, servidor) as (values
  ('public._mensajes_constancia(uuid)', false, false),
  ('public._constancia_chat(uuid,text)', false, false),
  ('public.mensajes_para_constancia_panel(uuid,integer)', true, false),
  ('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)', true, true),
  ('public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)', true, true),
  ('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])', true, true),
  ('public.enviar_existencia_mixto(uuid,text,timestamptz,text)', true, true),
  ('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)', true, true)
)
select e.firma, x.problema
  from esperadas e
  cross join lateral (select to_regprocedure(e.firma) as oid) p
  cross join lateral (values
    (case when p.oid is null then 'falta' end),
    (case when has_function_privilege('anon', p.oid, 'execute') then 'anon la ejecuta' end),
    (case when has_function_privilege('authenticated', p.oid, 'execute') <> e.panel
          then case when e.panel then 'authenticated ya no la ejecuta' else 'authenticated la ejecuta' end end),
    (case when has_function_privilege('service_role', p.oid, 'execute') <> e.servidor
          then case when e.servidor then 'service_role ya no la ejecuta' else 'service_role la ejecuta' end end)
  ) as x(problema)
 where x.problema is not null
 order by 1, 2;
```

**3. Huella por función.** El md5 del cuerpo, el mismo que da el archivo de la 0054, y sus atributos (como en la §0045): las tres nuevas y las cinco redefinidas, 8 renglones. Esperado: **ninguna fila**.

```sql
with esperadas(firma, md5, atributos) as (values
  ('public._mensajes_constancia(uuid)', 'b3ee2cb3908a0bfee114a79cb299e7d3', 'definer stable search_path="" lenguaje=sql strict=false devuelve=SETOF mensajes argumentos=p_pedido_id uuid'),
  ('public._constancia_chat(uuid,text)', '438beb493999e2ee38104ecc5b5815e2', 'definer stable search_path="" lenguaje=sql strict=false devuelve=record argumentos=p_pedido_id uuid, p_origen text, OUT mensaje_id bigint, OUT creado_en timestamp with time zone'),
  ('public.mensajes_para_constancia_panel(uuid,integer)', '9bb7c56b268abb77c3c1aa0f7c3c98bf', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_limite integer DEFAULT 20'),
  ('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)', 'f28ee97cc8fdcf66a251f5ff2ee2715a', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_motivo text, p_destino text DEFAULT ''ofrecer_eleccion''::text, p_constancia jsonb DEFAULT NULL::jsonb, p_nota_interna text DEFAULT NULL::text'),
  ('public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)', '09a87035cd4361cf564df89a06e59d6b', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_origen text, p_avisado_en timestamp with time zone, p_telefono_coincide boolean, p_nota text, p_monto_recibido numeric DEFAULT NULL::numeric, p_referencia text DEFAULT NULL::text, p_fecha_transferencia date DEFAULT NULL::date'),
  ('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])', '0b29f47a0a5caf691e9dcede82118ad5', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_origen text, p_avisado_en timestamp with time zone, p_telefono_coincide boolean, p_nota text, p_item_ids uuid[] DEFAULT NULL::uuid[]'),
  ('public.enviar_existencia_mixto(uuid,text,timestamptz,text)', '5237e134dc25573f11b92e4985d2ce28', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_origen text, p_avisado_en timestamp with time zone, p_nota text'),
  ('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)', 'ccb665527e30df14f5c4d7cbd0f47a63', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_tipo text, p_origen text, p_avisado_en timestamp with time zone, p_item_ids uuid[], p_nota text')
), reales as (
  select e.*, p.oid, md5(p.prosrc) as md5_real,
         concat_ws(' ', case when p.prosecdef then 'definer' else 'invoker' end,
                   case p.provolatile when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                   array_to_string(p.proconfig, ' '),
                   'lenguaje=' || (select l.lanname from pg_language l where l.oid = p.prolang),
                   'strict=' || p.proisstrict::text,
                   'devuelve=' || pg_get_function_result(p.oid),
                   'argumentos=' || pg_get_function_arguments(p.oid)) as atributos_reales
    from esperadas e
    left join pg_proc p on p.oid = to_regprocedure(e.firma)
)
select firma, case when oid is null then 'falta'
                   when md5_real <> md5 then 'otra definición'
                   else 'otros atributos: ' || atributos_reales end as problema
  from reales
 where oid is null or md5_real <> md5 or atributos_reales <> atributos
 order by 1;
```

**4. Nada se encendió.** Esperado: `36 | false`.

```sql
select public.version_esquema() as version_esquema,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida;
```

**5. La tienda web responde.** Después de fusionar y del despliegue de Vercel, `/api/health` está en `ok` (lo revisa `chat.sh`). Con la tienda apagada y sin mensajes, el panel no ofrece «Por mensaje en la tienda web»: todo se ve como antes.

A mano, con la sesión de la administradora (hoy `/api/health` no toca nada del chat y el contador del menú se traga el error):

- «Mensajes» abre la bandeja vacía y sin error;
- el detalle de un pedido muestra «Mensajes de este pedido» sin error;
- Reembolsos → «Devoluciones» carga.

### Reversa

**Orden:** primero se revierte el código, si ya se fusionó; después esta reversa y después la de la 0053. Si solo se revierte la base con el código nuevo publicado, la pestaña «Devoluciones» de Reembolsos se cae (pide `devoluciones.mensaje_id`).

- La corre `chat.sh reversa` (o `aplicar-0054.sh reversa`): es la primera, antes que la de la 0053.
- **Nada la detiene.** Vuelve las cinco a sus cuerpos de la 0048 y la 0049 (copias literales, con sus permisos), quita las tres nuevas y, al final, comprueba que las cinco quedaron con los md5 de antes.
- **`devoluciones`:** sin filas «chat», quita `devoluciones_mensaje_chat_check` y `mensaje_id` y regresa el CHECK de tres valores. Con alguna, esas dos cosas se quedan, sin error: es inofensivo, las funciones de antes no las usan (como el CHECK de `motivo_rechazo` en la reversa de la 0048).
- **Los datos se quedan:** las constancias «chat» de las compensaciones y de la bitácora y las filas `CANCELAR_POR_CLIENTA`. El panel viejo las muestra con el medio en crudo («chat»).
- Es re-ejecutable.

**Previas de la reversa (solo lectura).**

**i) Lo que quedó «por chat».** Informativa: cuántas devoluciones, compensaciones y filas de la bitácora tienen un mensaje como constancia, y cuántas filas `CANCELAR_POR_CLIENTA` hay. Con la tienda apagada y sin clientas, todo en `0`. Si `devoluciones_por_chat` no es `0`, la reversa deja `mensaje_id` y el CHECK con `'chat'` (arriba).

```sql
select (select count(*) from public.devoluciones where origen_aviso = 'chat') as devoluciones_por_chat,
       (select count(*) from public.compensaciones where constancia->>'medio' = 'chat') as compensaciones_por_chat,
       (select count(*) from public.auditoria_pedidos
         where datos_despues->'constancia'->>'medio' = 'chat' or datos_despues->>'origen' = 'chat') as bitacora_por_chat,
       (select count(*) from public.auditoria_pedidos where accion = 'CANCELAR_POR_CLIENTA') as cancelar_por_clienta;
```

**Verificación tras la reversa.**

**i) Lo nuevo ya no está.** Esperado: **ninguna fila**; cada fila dice qué se quedó.

```sql
select queda from (
  select 'función ' || f as queda from unnest(array[
    'public._mensajes_constancia(uuid)',
    'public._constancia_chat(uuid,text)',
    'public.mensajes_para_constancia_panel(uuid,integer)'
  ]) as f where to_regprocedure(f) is not null
) x order by 1;
```

**ii) Las cinco funciones, como antes de la 0054.** Esperado: **ninguna fila**. El md5 del cuerpo tal cual, el de los archivos de la 0048 y la 0049.

```sql
with esperadas(firma, md5) as (values
  ('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)', 'baf429901d27ce3b5f27eac218d706f9'),
  ('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])', 'cbefb689d9f067ba25fc30765ca144c5'),
  ('public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)', '2948e30383f62915bf4b82fbd408b658'),
  ('public.enviar_existencia_mixto(uuid,text,timestamptz,text)', 'cb0a42208a0d8b71820e4a419511c673'),
  ('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)', '12e485939137b8c44c2493e70060897b')
)
select e.firma, case when p.oid is null then 'falta' else 'otra definición' end as problema
  from esperadas e
  left join pg_proc p on p.oid = to_regprocedure(e.firma)
 where p.oid is null or md5(p.prosrc) <> e.md5
 order by 1;
```

**iii) `devoluciones`.** Informativa. Sin filas «chat»: `false | CHECK ((origen_aviso = ANY (ARRAY['mi_pedido'::text, 'correo'::text, 'whatsapp'::text]))) | 0`. Con alguna: `true`, el CHECK con `'chat'::text` y cuántas.

```sql
select exists (select 1 from pg_attribute
                where attrelid = 'public.devoluciones'::regclass and attname = 'mensaje_id'
                  and not attisdropped) as con_mensaje_id,
       (select pg_get_constraintdef(k.oid) from pg_constraint k
         where k.conrelid = 'public.devoluciones'::regclass
           and k.conname = 'devoluciones_origen_aviso_check') as check_origen,
       (select count(*) from public.devoluciones where origen_aviso = 'chat') as por_chat;
```

### Ensayo en local

- La 0054 dos veces con `psql -v ON_ERROR_STOP=1`, `reversa-0054.sql` dos veces y la 0054 dos veces más, sin errores; `npx supabase db reset` desde cero (0001 a 0054) deja las mismas funciones.
- `tests/integracion/constancia-chat.test.ts`: qué mensaje sirve (de la cuenta y de invitada, marcado con otro pedido, de la tienda, del minuto de la compra), el formato `chat:<id>`, la lista del panel y sus roles; y las cinco con un mensaje, con una fecha escrita, con un mensaje que no sirve, con «Reembolso» por transferencia y con WhatsApp, y sus firmas y permisos.
- `tests/rls/constancia-chat.test.ts`: quién ejecuta lo nuevo.
- `tests/integracion/reversa-0054.test.ts`, en una transacción que se deshace: reversa → H0 dos veces, 0054 → H1 dos veces, reversa → H0; con una devolución «chat» se quedan `mensaje_id` y el CHECK; la 0054 no aplica sin la 0053; y con correo o WhatsApp las cinco dejan lo mismo con la 0054 que sin ella, salvo `CANCELAR_POR_CLIENTA`.
- `tests/integracion/guarda-0054.test.ts`: la guarda deja pasar la pila y se detiene sin cada cosa que pide.
- `tests/integracion/runbook-0054.test.ts` corre aquí las previas a a d, la verificación 1 a 4 y las de la reversa tal como están escritas; la 1 ve lo que falta, la 2 un permiso de más o de menos y la 3 otra definición u otros atributos.
- `tests/constancia-chat.encendido.spec.ts`: la invitada escribe en «Mi pedido», la dueña registra «La clienta canceló…» eligiendo su mensaje y la bitácora lo dice; y una devolución desde Reembolsos con un mensaje. Con axe.

### Textos nuevos para el abogado

La 0054 no cambia nada de lo que ve la clienta en la tienda web ni en sus correos: los textos nuevos son del panel. Lo que sí cambia es que su mensaje cuenta como aviso, y eso pide estos textos del documento legal (diseño 18), que se publican antes de encender:

- **T&C 8.2**, suma: «Si nos escribes un mensaje en la tienda web, tu aviso cuenta desde la fecha y hora en que lo mandaste.». Las dos «escríbenos por WhatsApp o correo» pasan a «escríbenos un mensaje, por WhatsApp o por correo». La **política 1.2**, el mismo cambio. Y el texto de «Mi pedido» en `por_validar` (diseño 17.7, lo publica la Parte 3): «Si ya te enviamos lo de existencia, en línea solo puedes cancelar la preventa; mientras revisamos un comprobante, escríbenos un mensaje.»
- **T&C 14.4**, en lugar de su texto de hoy: «Un mensaje nuestro por WhatsApp o por los mensajes de la tienda web no arranca ningún plazo para ti: tus plazos siempre cuentan desde nuestro correo (cláusula 14.2). Tus mensajes sí cuentan como aviso: la fecha y hora de tu mensaje es la de tu aviso o tu solicitud.»
- **T&C 10.1** y **política 6.1**, suman: «No nos mandes tu CLABE en los mensajes de la tienda web.»
- **Aviso de privacidad, «5. Cuánto tiempo guardamos tus datos»**, en el renglón de los mensajes: «Si un mensaje tuyo sirvió para registrar algo de tu pedido (una cancelación, una devolución o reclamación, el envío de tus piezas en existencia o que nos escribiste a tiempo para pagar), copiamos su texto, su fecha y hora y su número al historial de ese pedido, que guardamos el mismo tiempo que tus pedidos.»

Para la dueña (panel; no van a la clienta): «Por mensaje en la tienda web», «¿Cuál mensaje?», «Sobre este pedido», «(solo fotos)», «Ver la conversación», «Elige el mensaje de la clienta.», «Elegir su mensaje», «Este pedido no tiene mensajes de la clienta en la tienda web.», «Mensaje en la tienda web n.º {número}: «{texto}»», «La clienta canceló · Avisó por mensaje en la tienda web el {fecha}: «{nota}»», «(lo registró la tienda por {medio})» y los textos de `CONSTANCIA_CHAT_INVALIDA` y `REEMBOLSO_POR_MENSAJE`.

Pregunta para el abogado: el enlace de «Mi pedido» es portador (T&C 12.3) y cancelar en línea con él pide un código (T&C 8.2). ¿Un mensaje mandado con el enlace, sin código, vale como aviso de cancelación o de devolución? La propuesta es que sí, como hoy un WhatsApp desde el teléfono del pedido; la clienta recibe «Cancelaste tu compra» en su correo.

---

## Etapa B · lo que falta para encender

La cadena deja la tienda apagada. Esto va después, en este orden. Claude pasa en el chat las direcciones exactas, paso a paso.

1. **Supabase** (§0045, «Después del SQL»):
   - TOTP habilitado en Authentication → Multi-Factor;
   - las plantillas «Confirm signup» y «Reset password»;
   - Site URL y `/auth/callback` en URL Configuration.
2. **Vercel (Production):**
   - `NEXT_PUBLIC_GA_MEASUREMENT_ID` no existe;
   - `NEXT_PUBLIC_SITE_URL` = `https://saskesitashop.com.mx`;
   - no hay variables nuevas.
3. **La dueña activa su verificación en dos pasos** en `/panel/seguridad/2fa`. Cierra sesión y vuelve a entrar: le debe pedir el código. Después, `ENFORCE_2FA=1` en Production y volver a desplegar.
4. **Textos legales con el abogado:** los textos nuevos y las preguntas de la «Etapa B» de cada sección.
5. **Datos de la dueña:**
   - el proveedor;
   - el correo y el WhatsApp de Configuración → Contacto, iguales a los del proveedor;
   - los datos bancarios, las tarifas y los tiempos de entrega;
   - el país de origen de todos los productos activos.
6. **Términos y Aviso de privacidad publicados.** El aviso dice «Vigente desde el {fecha que citan los Términos en la cláusula 15.1}». Va sin corchetes y sin la línea de las copias (§0050, «Etapa B»).
7. **Borrar los datos de prueba,** incluidos los correos de prueba de `suscriptores`, **antes** de encender: el Anexo J de `aplicar-0036.sh encender` pide que no quede nada de demostración a la vista (productos, pedidos ni la CLABE de la semilla). Los pedidos de demostración y de prueba ya se fueron antes de la cadena, con la limpieza de la revisión previa (arriba, «Limpieza de los pedidos de prueba»). Quedan sus archivos en el almacenamiento (la lectura 4 de la limpieza dice cuántos) y las cuentas de prueba, con sus puntos y su saldo a favor.
8. **Lecturas antes de encender.** Son de solo lectura y `aplicar-0036.sh encender` las corre desde `encender-antes/`:
   - `12-aviso.sql`, `select public.pendientes_aviso_privacidad();`: debe dar `{}`.
   - `13-avisame.sql` (informativa): cuántos «Avísame» quedan por avisar al encender. No salen todos a la vez: el barrido de `disparar_avisos` corre cada 5 minutos y encola a lo más 200 por corrida (0049, B7 T0); el resto sale en las corridas siguientes.

     ```sql
     select count(*) as avisame_al_encender from public.avisame a where a.avisado_en is null and public._avisame_comprable(a);
     ```

9. **El merge del #107 (`feat/fase8-extras`):** antes, activar Speed Insights en Vercel y las otras dos compuertas de la fase 8 (el aviso de cron-job.org y el Aviso de privacidad con la medición de visitas); después, `bash fusionar-cadena.sh 107`, que las pide con LISTO. Va antes del encendido: la tienda se enciende con la fase 8 ya publicada.
10. **`0036_programar_avisos.sql`** (Vault): ya quedó hecho en la Etapa A (marca `0036-avisos-verificada`). Solo se repite, como dice el runbook de la 0036, si cambian los secretos de Vault.
11. **El chat (§0053 y §0054), antes de encender:**
   - `bash chat.sh` terminada: las marcas `0053-verificada`, `0054-verificada` y `chat-publicada` (la cadena aplica la 0053 y la 0054 con la tienda apagada y después fusiona el PR de `feat/chat`).
   - `avisos-saskesita` activa: la previa e de §0053 la muestra. Si no sale activa, detente y avísale a Claude.
   - El Aviso de privacidad publicado con «mensajes con la tienda» (12 meses por mensaje y, si se activan, hasta 90 días en las copias de seguridad), y el aviso simplificado `mensajes` revisado por el abogado.
   - Los textos nuevos de «Mi pedido», de los correos (13.3 del diseño del chat, filas 1 a 9) y de las constancias por mensaje, revisados por el abogado y publicados (§0053 y §0054, «Textos nuevos para el abogado»).
   - Las filas 10 y 11 de 13.3 (la bonificación), con la versión del abogado, en un PR aparte que cambia juntos `saskesita/src/lib/avisos/plantillas/componer.ts:331-334`, `saskesita/src/lib/avisos/plantillas/dinero.ts:99-102`, `saskesita/src/lib/legales/politica-fase3.ts:76` y los Términos y Condiciones publicados. Mientras, esos dos correos siguen con «Ver mi pedido», sin `botonChat`.
   - Dos arreglos aparte, después del PR del chat y antes de encender (diseño del chat, sección 19): la cuota en MB de los comprobantes, que hoy solo suma lo registrado, y una forma de borrar desde el panel la cuenta que una clienta pide cancelar (con ella se va su conversación).
12. **`bash aplicar-0036.sh encender`.**
   - Exige las seis verificadas, de `0045-verificada` a `0050-verificada`, y `antes-de-encender-publicada`.
   - Además de las de la 0036, tiene estas compuertas: `productos_sin_pais`, `aviso_privacidad`, `contacto_proveedor` y `festivos`.
   - Sus copias de `0036_activar.sql` y de `invariantes_pedido_confiable.sql` (la versión de la 0048) se volvieron a fijar en B7 T10, con su sha256 en `HUELLAS` y en `ORIGEN.txt`.
13. **Humo del chat en producción (con la tienda ya encendida):** con una cuenta de prueba de la dueña y un iPhone real:
   - el pedido de prueba: con la tienda encendida es un pedido real (aparta existencias, manda correos y sale en «Hoy»). Usa un pedido por transferencia de una pieza con existencia de sobra, a nombre de la cuenta de prueba; al terminar, cancélalo en el panel (La clienta canceló · WhatsApp) o déjalo vencer; su conversación se borra sola a los 12 meses;
   - escribir como invitada, desde el enlace de un pedido de prueba, y con la cuenta;
   - mandar solo una foto del carrete (el iPhone la guarda en HEIC: la tienda web la manda como JPEG; si dice que no puede, avísale a Claude);
   - después, elegir tres fotos del carrete a la vez: la pestaña no debe cerrarse ni volver a cargarse sola (el iPhone las reduce las tres al mismo tiempo); si se cae, avísale a Claude;
   - responder desde el panel y ver la respuesta en el iPhone sin recargar;
   - en un pedido de prueba con un mensaje, ver que «Cancelar» ofrece «Por mensaje en la tienda web» con ese mensaje, **sin registrar nada**.
14. **Cuando el repositorio vuelva a ser privado y funcione el respaldo con datos (#83):** publicar el aviso con la línea de las copias de seguridad (§0050, D10).

---

## Días inhábiles del año siguiente

Los plazos en días hábiles (T&C 2.5, 6.x y 8.1) saltan los días de `public.dias_inhabiles`. Los oficiales (`fijo = true`: el art. 74 de la Ley Federal del Trabajo y los días en que los bancos no abren) vienen de la 0036 y llegan al **25 de diciembre de 2028**. Un año sin cargar cuenta sus festivos como hábiles sin que nadie lo note. Los días que agrega la dueña en Configuración (vacaciones, `fijo = false`) no cargan el año.

- **Cuándo:** cada diciembre, el año subsiguiente (en diciembre de 2027, el de 2029). `saskesita/tests/integracion/horizonte-festivos.test.ts` falla desde el 26 de diciembre si los oficiales no llegan a 365 días de hoy, y `0036_activar.sql` no enciende la tienda si no llegan a 180 (compuerta `festivos`, B7 T9).
- **Quién:** el usuario, en el SQL Editor de producción. **No es de solo lectura:** agrega filas a `dias_inhabiles` (cada cambio queda en la bitácora de auditoría). Es re-ejecutable.
- **Antes de correrlo:** las fechas de la ley ya se saben: los lunes del art. 74 van calculados (primer lunes de febrero, tercer lunes de marzo y tercer lunes de noviembre) y Jueves y Viernes Santo salen de la Semana Santa de ese año. Cuando la CNBV publique en el Diario Oficial el calendario de días inhábiles bancarios de ese año (en diciembre del año anterior), compáralo: si trae un día más, agrégalo con la misma forma.
- **En 2030**, agrega además el 1 de octubre de 2030 (transmisión del Poder Ejecutivo Federal, art. 74 de la LFT): `('2030-10-01', 'Transmisión del Poder Ejecutivo Federal (LFT art. 74)', true)`. Los días de elecciones caen en domingo y no cambian ningún plazo.
- **En local** (y en el CI), el mismo SQL va en una migración nueva: la base local sale de las migraciones.
- Si la dueña ya había agregado como vacaciones un día que es oficial, queda oficial (`fijo = true`) con el nombre oficial.

**Cargar el año.** El ejemplo es 2029; para otro año, cambia las fechas.

```sql
insert into public.dias_inhabiles (fecha, motivo, fijo) values
  ('2029-01-01', 'Año Nuevo (LFT art. 74)', true),
  ('2029-02-05', 'Día de la Constitución, primer lunes de febrero (LFT art. 74)', true),
  ('2029-03-19', 'Natalicio de Benito Juárez, tercer lunes de marzo (LFT art. 74)', true),
  ('2029-03-29', 'Jueves Santo (inhábil bancario)', true),
  ('2029-03-30', 'Viernes Santo (inhábil bancario)', true),
  ('2029-05-01', 'Día del Trabajo (LFT art. 74)', true),
  ('2029-09-16', 'Día de la Independencia (LFT art. 74)', true),
  ('2029-11-02', 'Día de Muertos (inhábil bancario)', true),
  ('2029-11-19', 'Día de la Revolución, tercer lunes de noviembre (LFT art. 74)', true),
  ('2029-12-12', 'Día de la Virgen de Guadalupe (inhábil bancario)', true),
  ('2029-12-25', 'Navidad (LFT art. 74)', true)
on conflict (fecha) do update set motivo = excluded.motivo, fijo = true
 where not public.dias_inhabiles.fijo;
```

**Revisar.** Esperado: `11 | 2029-12-25` (los oficiales de 2029 y hasta dónde llegan).

```sql
select count(*) filter (where fijo and fecha between '2029-01-01' and '2029-12-31') as oficiales_2029,
       max(fecha) filter (where fijo) as cubre_hasta
  from public.dias_inhabiles;
```
