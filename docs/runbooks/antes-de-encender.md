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
