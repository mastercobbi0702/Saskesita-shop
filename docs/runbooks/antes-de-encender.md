# Antes de encender · guía de producción de las migraciones 0045 a 0050

Es la única guía de la cadena «antes de encender» (rama `fix/antes-de-encender`, un solo PR en borrador). Cada migración tiene su sección con lo que hace, las lecturas previas, la verificación y la reversa. Cada bloque agrega la suya al cerrar (0046 a 0050), y el último agrega la lista de la Etapa B.

- **Quién la corre:** el usuario, con un solo script, `.superpowers/scripts/antes-de-encender.sh`. Hace el respaldo, las previas, la aplicación y la verificación de cada migración, en orden, y se detiene en el primer fallo. Lo escribe y lo ensaya en local el bloque B7. Claude no se conecta a producción. Las consultas de esta guía son las que corre ese script; también sirven a mano en el SQL Editor de Supabase y son de solo lectura, salvo donde se diga otra cosa.
- **Orden:** primero el SQL y después el código. El PR se fusiona una sola vez, después de verificar la 0050.
- **Hoy:** en producción solo hay una administradora, no hay clientas y la tienda web sigue apagada. `version_esquema()` se queda en 36: ninguna migración de la cadena enciende nada.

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

**b) Todavía no se aplicó.** Esperado: `true | true | 0044`.

```sql
select to_regprocedure('public.soy_personal()') is null as sin_soy_personal,
       not exists (select 1 from pg_trigger where tgname = 'trg_pedidos_guardar_direccion') as sin_trigger,
       (select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}$') as ultima;
```

Si sale `false | false | 0045`, la 0045 ya está aplicada: pasa a la verificación.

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

**6. Invariantes del dinero (pedido confiable).** No es el invariante de la 0045 (ese es el 1b): revisa que pedidos, pagos y existencias apartadas cuadren (I1 a I9, runbook 0036). Va aquí porque la 0045 agrega un trigger a `pedidos`. Corre `saskesita/supabase/snippets/invariantes_pedido_confiable.sql`. Esperado: **vacío**.

En la pila local salen 2 filas I4 que vienen de antes de la 0045 y que la 0045 no cambia: las variantes `c1000000-0000-0000-0000-000000000002` y `c1000000-0000-0000-0000-000000000008`, con «reservado 0, esperado 1». Son de los pedidos de ejemplo #1002 y #1005 de `0003_seed.sql`.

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

**b) Todavía no se aplicó.** Esperado: `true | true | false | 0045`.

```sql
select to_regclass('public.saldo_consumos') is null as sin_saldo_consumos,
       not exists (select 1 from pg_trigger where tgname = 'trg_productos_pais_activo') as sin_trigger,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida,
       (select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}$') as ultima;
```

- Si sale `false | false | false | 0046`, la 0046 ya está aplicada: pasa a la verificación.
- Si `tienda_encendida` sale en `true`, **detente**: la cadena se aplica con la tienda apagada (Etapa A).

**c) Informativos.** No detienen nada. `activos_sin_pais` son los productos que la dueña debe completar antes de encender (Panel → Productos; «Hoy» también los lista). `saldos_por_expirar` es el saldo vencido que la primera corrida del mantenimiento después de aplicar la 0046 pasará a `'expirado'`, aunque la tienda siga apagada.

```sql
select (select count(*) from public.productos
         where estado = 'activo' and coalesce(btrim(pais_origen), '') = '') as activos_sin_pais,
       (select count(*) from public.saldos_a_favor
         where estado = 'disponible'
           and expira_en < (now() at time zone 'America/Mexico_City')::date) as saldos_por_expirar;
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

**5. Huella por función.** El md5 del cuerpo de cada función, el mismo que da el archivo de la 0046. Se compara función por función, no con la huella de todo `public`, porque en producción el formato de otras funciones difiere. Vale justo después de la 0046: una migración posterior que redefina alguna de estas funciones lo dice en su sección. Esperado: **ninguna fila**.

```sql
with esperadas(firma, md5) as (values
  ('public.crear_pedido(jsonb)', 'c6dadb27da5dd245fe548d0900113209'),
  ('public.reponer_credito_pedido(uuid)', '42113fd3ce8f587cd6af4a141a4590bb'),
  ('public._caida_total(uuid,text,text)', '813ccdf722387c45bd394e30d893b3c7'),
  ('public._cancelar_pedido_interno(uuid,text,text)', '2e60521a2f0dbbfa731dedd90b7f8708'),
  ('public._emitir_credito(uuid)', '74297c9377c2b7dcba2529af8a71baba'),
  ('public._aplicar_eleccion(uuid,text,text,text,text,text,timestamp with time zone)', 'ad5aee895d2acfa071afd51f14f156ca'),
  ('public.mantenimiento_diario()', '8ba4aedf95b9f474779bd391948f4d3c'),
  ('public._reponer_saldo_usado(uuid,uuid,numeric)', '3832300b586321abd010e9abb6d94471'),
  ('public._asignar_saldo_usado(uuid,numeric)', 'b3fe5ef327fabc9870dd27ef29f04d59'),
  ('public._productos_pais_activo()', 'a7082cd08a320aa8f1962efc5208f8f5')
)
select e.firma, case when p.oid is null then 'falta' else 'otra definición' end as problema
  from esperadas e
  left join pg_proc p on p.oid = to_regprocedure(e.firma)
 where p.oid is null or md5(p.prosrc) <> e.md5
 order by 1;
```

**6. Nada se encendió.** Esperado: `36`.

```sql
select public.version_esquema();
```

**7. Invariantes del dinero (pedido confiable).** Va aquí porque la 0046 cambia cómo vuelve el saldo. Corre `saskesita/supabase/snippets/invariantes_pedido_confiable.sql`. Esperado: **vacío**. En la pila local salen las mismas 2 filas I4 de los pedidos de ejemplo descritas en la §0045.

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
