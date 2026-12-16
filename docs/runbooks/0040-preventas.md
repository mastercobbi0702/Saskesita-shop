# Aplicar la fase 5 · Preventas de primera

Agrega a las preventas **cierre**, **cupo** y **límite por persona**; reparte las piezas que llegan **en orden de compra** (D6); y suma la pantalla «Preventas» del panel (llegada por producto con vista previa, cambiar fecha, cerrar, cancelar por el proveedor y pasar a existencia). **No borra datos.** Cambia `crear_pedido` en una sola línea (revisa cierre, cupo y límite antes de apartar) y agrega funciones y triggers.

**Antes de todo:** la fase 3 va primero. Esta guía se sigue solo cuando la 0037 ya esté en producción (runbook `docs/runbooks/0036-pedido-confiable.md`). Compruébalo en el SQL Editor, solo lectura:

```sql
select has_function_privilege('authenticated', 'public.validar_pago(uuid,boolean)'::regprocedure, 'execute') as validar_pago_abierto,
       to_regprocedure('public._cancelar_renglones_preventa(uuid, uuid[], text, text)') is not null as fase3_3d;
```

Esperado: `false | true`. Si sale otra cosa, **detente**: la fase 3 todavía no cierra.

**Orden:** primero el SQL en producción, después el merge del PR. Al revés, el panel (la pantalla «Preventas» y el editor de productos) pediría columnas y funciones que todavía no existen y fallaría; la ficha pública no se cae (sale sin cierre ni cupo y deja un aviso en los registros). Con el SQL primero, la tienda web de hoy sigue igual hasta el merge.

Archivos (si el PR dice otros números, usa esos): `saskesita/supabase/migrations/0040_preventas_de_primera.sql` y `saskesita/supabase/migrations/0041_preventas_cierre.sql`.

## 0. Respaldo (obligatorio: el plan Free no guarda respaldos de datos)

Desde tu equipo, en `saskesita/` y con la CLI enlazada al proyecto de producción. Los archivos van a `~/respaldos-saskesita/`, **fuera del repositorio** (traen datos personales):

```bash
mkdir -p ~/respaldos-saskesita
supabase db dump --linked -f ~/respaldos-saskesita/respaldo-esquema-$(date +%Y%m%d).sql
supabase db dump --linked --role-only -f ~/respaldos-saskesita/respaldo-roles-$(date +%Y%m%d).sql
supabase db dump --linked --data-only --use-copy -f ~/respaldos-saskesita/respaldo-datos-$(date +%Y%m%d).sql
ls -lh ~/respaldos-saskesita   # los 3 archivos, el de datos con más de 0 bytes
```

Guárdalos cifrados.

## 1. Lecturas previas: solo SELECT

En el SQL Editor de producción (Supabase → SQL Editor → New query). Guarda cada resultado en una nota con la fecha de hoy.

**a) Preventas sin fecha estimada.** El script se niega a correr si hay alguna (la ley pide la fecha antes de comprar):

```sql
select id, nombre, estado from public.productos where es_preventa and fecha_estimada_llegada is null order by nombre;
```

Esperado: ninguna fila. Si sale alguna, la dueña le pone su fecha en el panel (Productos → Editar) o le quita «Es preventa», y vuelves a correr la consulta.

**b) Preventas con piezas disponibles.** Desde esta fase, las piezas disponibles de una preventa se reparten a las clientas en fila cuando se cancela un pedido con piezas apartadas o la dueña pulsa «Repartir». Si alguna pieza capturada **no existe**, el sistema le diría «¡Llegó!» a una clienta sin tenerla:

```sql
select p.nombre,
       coalesce(nullif(concat_ws(' · ', v.talla, v.color), ''), 'Única') as variante,
       i.stock_actual - i.stock_reservado as disponibles,
       (select count(*) from public.pedido_items pi join public.pedidos pe on pe.id = pi.pedido_id
         where pi.variante_id = v.id and pi.es_preventa and pi.cancelado_en is null
           and pi.llegada_registrada_en is null and pe.estado = 'preventa_anticipo') as pedidos_esperando
  from public.productos p
  join public.variantes v on v.producto_id = p.id
  join public.inventario i on i.variante_id = v.id
 where p.es_preventa and i.stock_actual > i.stock_reservado
 order by p.nombre;
```

Por cada fila, la dueña confirma si esas piezas **están en la tienda**:
- si no están, las pone en 0 en el panel (Inventario → ajuste) **antes** del paso 2;
- si están y hay pedidos esperando, después del merge entra a «Preventas», abre el producto y pulsa «Repartir» (la vista previa dice a quién le toca).

**c) Que el script todavía no esté aplicado:**

```sql
select to_regprocedure('public.repartir_fila(uuid, boolean, integer, text)') as repartir_fila,
       has_function_privilege('anon', 'public.crear_pedido(jsonb)'::regprocedure, 'execute') as crear_pedido_anon;
```

Esperado: `repartir_fila` vacío (null). Anota `crear_pedido_anon`: en el paso 3 debe salir igual.

**d) Respaldo de lo que el script toca: exportar a CSV** (botón **Export → CSV** del resultado):

```sql
select id, nombre, slug, estado, es_preventa, fecha_estimada_llegada from public.productos where es_preventa;
```

## 2. Aplicar

1. Abre `0040_preventas_de_primera.sql` del PR.
2. Copia **todo** su contenido (empieza con un comentario, sigue con `begin;` y termina con `commit;`) en una consulta nueva y pulsa **Run**.

Esperado: «Success. No rows returned». Va en una sola transacción: si sale cualquier error, **no se cambió nada**.
- `GUARDA_FASE5 fecha: …`: hay preventas sin fecha (lista en el mensaje). Vuelve al paso 1a.
- `GUARDA_FASE5: falta la 0036`: la fase 3 no está; **detente** y avisa.
- `canceling statement due to lock timeout`: alguien estaba comprando o editando; espera 5 minutos y vuelve a pulsar **Run**.
- Cualquier otro error: copia el mensaje completo y avisa.

## 3. Verificar como postgres: solo lectura

```sql
select count(*) from pg_proc
 where pronamespace = 'public'::regnamespace
   and proname in ('preventa_resumen', '_apartadas_preventa', '_apartar_preventas', '_fila_preventa', 'repartir_fila',
                   '_repartir_sin_esperar', 'registrar_llegada_producto', 'vista_previa_llegada_producto', 'saltar_en_fila',
                   'cambiar_fecha_estimada', 'cancelar_preventa_producto', 'panel_preventas', 'panel_fila_preventa');
```

Esperado: `13`.

```sql
select tgname from pg_trigger
 where not tgisinternal
   and tgname in ('trg_pedido_items_en_turno', 'trg_pedido_items_preventa', 'trg_pedidos_preventa', 'trg_productos_preventa')
 order by 1;
```

Esperado: las 4.

```sql
select has_function_privilege('anon', 'public.preventa_resumen(uuid[])', 'execute') as resumen_publico,
       has_function_privilege('anon', 'public.registrar_llegada_producto(uuid,integer,text)', 'execute') as llegada_anon,
       has_function_privilege('authenticated', 'public.repartir_fila(uuid,boolean,integer,text)', 'execute') as interna,
       has_function_privilege('anon', 'public.crear_pedido(jsonb)'::regprocedure, 'execute') as crear_pedido_anon,
       pg_get_functiondef('public.crear_pedido(jsonb)'::regprocedure) like '%_apartar_preventas%' as crear_pedido_nuevo;
```

Esperado: `true | false | false | (lo mismo que en 1c) | true`.

Si «Avísame» (fase 4, 0039) ya está en producción, su premisa lee el cierre y el cupo de esta fase con SQL dinámico (sin la fase 4 la función no existe y sale `true | false`):

```sql
select to_regprocedure('public._avisame_comprable(public.avisame)') is null as sin_avisame,
       coalesce(pg_get_functiondef(to_regprocedure('public._avisame_comprable(public.avisame)')) like '%preventa_cierre_en%', false) as con_cierre_y_cupo;
```

Esperado: con «Avísame», `false | true`. Si sale `false | false`, en producción quedó una premisa sin cierre ni cupo (no es la de la 0039): **detente** y avisa, porque «Cerrar ahora» avisaría «se abrió» a quien espera. Esta fase no la redefine (cruce de planes). Si «Avísame» se aplica **después** de esta fase, repite esta consulta al terminar.

```sql
select conname, convalidated from pg_constraint
 where conrelid = 'public.productos'::regclass and conname like 'chk_productos_preventa_%' order by 1;
```

Esperado: `chk_productos_preventa_cupo | true`, `chk_productos_preventa_fecha | false` y `chk_productos_preventa_limite | true`.

## 4. Verificar como anónimo (lo que ve la tienda web): solo lectura

```sql
begin;
set local role anon;
select * from public.preventa_resumen(array(select id from public.productos where es_preventa and estado = 'activo' limit 5));
rollback;
```

Esperado: «Success. No rows returned» (el editor solo muestra la última sentencia). Si en su lugar sale `permission denied`, avisa.

## 5. El cierre: validar la fecha obligatoria

1. Abre `0041_preventas_cierre.sql` del PR, cópialo completo y pulsa **Run**.
2. Verifica:

```sql
select convalidated from pg_constraint where conname = 'chk_productos_preventa_fecha';
```

Esperado: `true`. Si sale `GUARDA_FASE5_CIERRE: … preventa(s) sin fecha`, alguien guardó una preventa sin fecha entre el paso 2 y este (no debería poder): vuelve al paso 1a y repite.

## 6. Registrar las migraciones en el historial (opcional)

Solo si existe la tabla del historial (`select to_regclass('supabase_migrations.schema_migrations');` no vacío). Usa los números finales del PR; nunca los provisionales:

```sql
insert into supabase_migrations.schema_migrations (version, name)
values ('0040', 'preventas_de_primera'), ('0041', 'preventas_cierre')
on conflict do nothing;
```

## 7. Merge y revisión

1. Haz merge del PR.
2. Cuando Vercel publique, abre `https://saskesitashop.com.mx/api/health`. Esperado: `"status":"ok"`.
3. Abre el panel → «Preventas»: salen los productos en preventa con su estado y sus conteos.
4. Abre la ficha de una preventa: el bloque de preventa se ve igual que antes (sin cierre ni cupo, hasta que la dueña los capture).

Si algo dice que falta una función o una columna (PGRST202 o PGRST204), recarga el esquema de la API:

```sql
notify pgrst, 'reload schema';
```

## 8. Textos legales (el mismo día del merge)

La fase 3 se publicó con la «versión fase 3» de los textos (encabezado de `docs/legal/2026-11-27-borrador-textos-legales.md`). Con esta fase encendida:
- **T&C 3.7:** se publica la **versión completa**, con la oración «Algunas preventas tienen fecha de cierre…». Es una versión nueva de los Términos: la dueña la publica desde `/panel/legales`, con el visto bueno del abogado si todavía no revisó esa oración.
- **T&C 6.1 y 6.7:** el texto no cambia; desde hoy el correo de cambio de fecha y el reparto en orden los hace el sistema, no la dueña a mano.
- **Ficha §3.1, «Solo si existen»:** ya no se publica a mano; la ficha lo muestra sola cuando la preventa tiene cierre, cupo o límite.

## 9. Tareas de la dueña (no bloquean)

- Capturar cierre, cupo y límite por persona en las preventas que los necesiten (Productos → Editar; todos son opcionales).
- Si en el paso 1b quedaron piezas que sí existen y había pedidos esperando: «Preventas» → producto → «Repartir».
- Cuando llegue una preventa: «Preventas» → producto → «Registrar llegada» con las piezas que llegaron, revisar la vista previa y confirmar. Ya no se marca pedido por pedido.

## 10. Si algo sale mal (reversa)

**Primero el código, después la base:**

1. Revierte el PR (`git revert` del merge y merge del revert). Si usas *Instant Rollback* de Vercel, después haz «Undo rollback» o `vercel promote` del despliegue bueno: en Hobby solo vuelve un paso y apaga la asignación automática de dominios.
2. Exporta a CSV lo que la dueña haya capturado:

```sql
select id, nombre, preventa_cierre_en, preventa_cupo, preventa_limite_por_persona
  from public.productos
 where preventa_cierre_en is not null or preventa_cupo is not null or preventa_limite_por_persona is not null;
```

3. Pega en el SQL Editor el contenido de `saskesita/supabase/reversa/reversa-0040.sql` y pulsa **Run**. Deja las columnas y el CHECK de la fecha (no se pierde nada; sin la fase 5 nadie los lee) y devuelve `crear_pedido` a la de la fase 3.
4. Verifica:

```sql
select to_regprocedure('public.repartir_fila(uuid, boolean, integer, text)') is null as sin_reparto,
       pg_get_functiondef('public.crear_pedido(jsonb)'::regprocedure) not like '%_apartar_preventas%' as crear_pedido_fase3,
       has_function_privilege('anon', 'public.crear_pedido(jsonb)'::regprocedure, 'execute') as crear_pedido_anon;
```

Esperado: `true | true | (lo mismo que en 1c)`.

Las llegadas que ya se registraron por producto quedan registradas (piezas apartadas, «¡Llegó!» enviado); la reversa no las deshace.
