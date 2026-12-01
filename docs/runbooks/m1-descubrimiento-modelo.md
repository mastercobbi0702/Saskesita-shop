# Aplicar M1 · Modelo de descubrimiento (fase 7a)

Crea las tablas de **fabricantes** y **series**, las especificaciones de los productos (escala, altura, material y país de origen) y la columna que usará el buscador. **No borra ni cambia** datos: solo agrega. Llena los fabricantes a partir de la marca que ya tienen los productos, y la escala, la altura y el material a partir de su ficha técnica, sin tocarlas.

**Antes de todo:** la fase 3 va primero. M1 se aplica solo cuando la 0037 ya esté en producción (Paso 8 de `docs/runbooks/0036-pedido-confiable.md`). Compruébalo en el SQL Editor, solo lectura:

```sql
select has_function_privilege('authenticated', 'public.validar_pago(uuid,boolean)'::regprocedure, 'execute') as validar_pago_abierto;
```

Esperado: `false`. Si sale `true`, **detente**: la fase 3 todavía no cierra.

**Orden:** primero el SQL en producción, después el merge del PR. **No hagas el merge antes.** Si llegara antes por error, la tienda web sigue vendiendo (la ficha del producto cae a su versión anterior) y `/api/health` responde 503, que el aviso automático convierte en correo, pero **el panel se rompe** hasta que corras el SQL:

- al abrir un producto para editarlo sale «no encontrado» (404);
- crear o guardar un producto falla;
- **Series** y **Fabricantes** salen vacías y no dejan guardar.

En ese caso no captures nada en el panel: aplica el SQL cuanto antes (pasos 0 a 4) o revierte el merge (paso 7, punto 1).

Archivo: `saskesita/supabase/migrations/0038_descubrimiento_modelo.sql` (si el PR dice otro número, usa ese).

## 0. Respaldo (obligatorio: el plan Free no guarda respaldos de datos)

Desde tu equipo, en `saskesita/` y con la CLI enlazada al proyecto de producción. Los archivos se escriben en `~/respaldos-saskesita/`, **fuera del repositorio**, para que nunca se suban por error (traen datos personales):

```bash
mkdir -p ~/respaldos-saskesita
supabase db dump --linked -f ~/respaldos-saskesita/respaldo-esquema-$(date +%Y%m%d).sql
supabase db dump --linked --role-only -f ~/respaldos-saskesita/respaldo-roles-$(date +%Y%m%d).sql
supabase db dump --linked --data-only --use-copy -f ~/respaldos-saskesita/respaldo-datos-$(date +%Y%m%d).sql
ls -lh ~/respaldos-saskesita   # los 3 archivos, el de datos con más de 0 bytes
```

Guárdalos cifrados. Si ya corre el respaldo automático con datos (PR #83 con GitHub Actions funcionando), descarga también el artefacto del día.

## 1. Lecturas previas (M0): solo SELECT

En el SQL Editor de producción (Supabase → SQL Editor → New query). Guarda cada resultado en una nota con la fecha de hoy.

**a) Extensiones disponibles**

```sql
select name, installed_version from pg_available_extensions where name in ('unaccent','pg_trgm');
```

Esperado: las dos filas. `unaccent` puede salir con `installed_version` vacío (M1 la instala).

**b) Dónde están instaladas**

```sql
select extname, extnamespace::regnamespace from pg_extension where extname in ('pg_trgm','unaccent');
```

Anota el esquema de `pg_trgm` (en local es `public`): la fase 7b lo necesita.

**c) Que fabricantes y series todavía no existan**

```sql
select to_regclass('public.fabricantes') fab, to_regclass('public.franquicias') fra;
```

Esperado: las dos vacías (null). **Si alguna trae valor, detente** y avisa: M1 no se aplica sobre tablas existentes.

**d) Marcas actuales (de aquí salen los fabricantes)**

```sql
select btrim(marca) marca, count(*) from public.productos group by 1 order by 2 desc;
```

**e) Etiquetas de la ficha técnica (de aquí salen escala, altura y material)**

```sql
select a->>'etiqueta' etiqueta, count(*) from public.productos, jsonb_array_elements(atributos) a group by 1 order by 2 desc;
```

**f) ¿Ya existe el país de origen? (lo crea la fase 3)**

```sql
select column_name, column_default, is_nullable
  from information_schema.columns
 where table_schema = 'public' and table_name = 'productos' and column_name = 'pais_origen';
```

Anota si salió una fila (la fase 3 ya la creó) o ninguna (la creará M1). La reversa depende de esto.

**g) Respaldo de lo que M1 lee: exportar a CSV**

Corre cada consulta y usa el botón **Export → CSV** del resultado:

```sql
select id, slug, nombre, marca, atributos, categoria_id from public.productos;
```

```sql
select * from public.categorias;
```

## 2. Aplicar

1. Abre el archivo de la migración del PR.
2. Copia **todo** su contenido (empieza con un comentario, sigue con `begin;` y termina con `commit;`) en una consulta nueva y pulsa **Run**.

Esperado: «Success. No rows returned». Todo va en una sola transacción: si sale cualquier error, **no se cambió nada**.
- `fabricantes/franquicias ya existen: revisar antes de aplicar`: avisa, no lo vuelvas a correr.
- `canceling statement due to lock timeout`: alguien estaba usando la tabla de productos; espera 5 minutos y vuelve a pulsar **Run**.
- Cualquier otro error: copia el mensaje completo y avisa.

## 3. Verificar como postgres: solo lectura

```sql
select relname, relrowsecurity from pg_class where oid in ('public.fabricantes'::regclass, 'public.franquicias'::regclass);
```

Esperado: `fabricantes | true` y `franquicias | true`.

```sql
select tablename, policyname, roles, cmd from pg_policies where tablename in ('fabricantes','franquicias') order by 1, 2;
```

Esperado: 4 filas: `fabricantes_admin_all` (ALL), `fabricantes_select_publico` (SELECT, anon y authenticated), `franquicias_admin_all` (ALL) y `franquicias_select_publico` (SELECT).

```sql
select has_table_privilege('anon','public.franquicias','insert'), has_table_privilege('anon','public.fabricantes','insert');
```

Esperado: `false | false`.

```sql
select id, slug, marca from public.productos where nullif(btrim(marca),'') is not null and fabricante_id is null;
```

Esperado: solo productos con la marca escrita en japonés u otro alfabeto no latino (no se pueden convertir en fabricante automáticamente; la dueña los asigna a mano).

```sql
select public.normalizar_busqueda('Pokémon: ¡Figura 1/7 de 25cm!');
```

Esperado: `pokemon figura 1x7 de 25 cm`.

```sql
select column_default, is_nullable from information_schema.columns where table_schema='public' and table_name='productos' and column_name='pais_origen';
```

Esperado: `null | YES` (sin valor por omisión).

```sql
select count(*) from public.productos where estado = 'activo' and pais_origen is null;
```

Es el número de productos activos cuyo país de origen falta capturar.

```sql
select count(*) filter (where fabricante_id is not null) con_fabricante,
       count(*) filter (where escala is not null) con_escala,
       count(*) filter (where altura_cm is not null) con_altura,
       count(*) filter (where material is not null) con_material
  from public.productos;
```

Informativo: cuánto llenó M1 desde la marca y la ficha técnica.

## 4. Verificar como anónimo (lo que ve la tienda web): solo lectura

```sql
begin;
set local role anon;
select count(*) from public.fabricantes;
select count(*) from public.franquicias;
select id, fabricante_id, franquicia_id, escala, altura_cm, material, pais_origen from public.productos limit 1;
select public.normalizar_busqueda('Pokémon');
rollback;
```

Esperado: «Success. No rows returned». El editor solo muestra el resultado de la **última** sentencia (`rollback`); si alguna de las 4 consultas fallara, en su lugar saldría el error (por ejemplo `permission denied`). Los conteos no hacen falta: aquí solo importa que no haya error.

Si después del merge la ficha o `/api/health` dicen que falta una relación (PGRST200 o PGRST205), recarga el esquema de la API:

```sql
notify pgrst, 'reload schema';
```

## 5. Registrar la migración en el historial (opcional)

Solo si existe la tabla del historial (`select to_regclass('supabase_migrations.schema_migrations');` no vacío):

```sql
insert into supabase_migrations.schema_migrations (version, name) values ('0038', 'descubrimiento_modelo') on conflict do nothing;
```

Usa el número final del PR. Nunca registres números provisionales.

## 6. Después

1. Haz merge del PR.
2. Cuando Vercel publique, abre `https://saskesitashop.com.mx/api/health`. Esperado: `"status":"ok"` y `"modelo_catalogo":"ok"`.
3. Abre la ficha de un producto con marca: debe salir «Especificaciones» con «Fabricante».

## 7. Si algo sale mal (reversa)

**Primero el código, después la base:**

1. Revierte el PR (`git revert` del merge y merge del revert). Si usas *Instant Rollback* de Vercel, después haz «Undo rollback» o `vercel promote` del despliegue bueno: en Hobby solo vuelve un paso y apaga la asignación automática de dominios.
2. Exporta a CSV lo que la dueña haya capturado:

```sql
select id, slug, fabricante_id, franquicia_id, escala, altura_cm, material, pais_origen, destacado_portada
  from public.productos
 where fabricante_id is not null or franquicia_id is not null or escala is not null
    or altura_cm is not null or material is not null or pais_origen is not null or destacado_portada;
```

```sql
select * from public.fabricantes;
```

```sql
select * from public.franquicias;
```

3. Pega en el SQL Editor el contenido de `docs/runbooks/m1-descubrimiento-modelo.reversa.sql` y pulsa **Run**. Si en el paso 1f **no** existía `pais_origen` y la fase 3 todavía no se aplicó, corre aparte `alter table public.productos drop column if exists pais_origen;`.
4. Verifica: `select to_regclass('public.fabricantes'), to_regclass('public.franquicias');` → las dos vacías.
