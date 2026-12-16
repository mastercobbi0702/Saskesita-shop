# 0039 · «Avísame» (fase 4) · guía de producción

Se aplica **antes** del merge del PR de la fase 4, el mismo día, con la fase 3
(0036/0037) y la M1 de la 7a ya aplicadas. Solo SQL Editor; sin CLI.

## 0. Antes
- Respaldo manual (Supabase Free no tiene respaldos de datos): `supabase db dump --data-only --use-copy` más esquema y roles, guardados cifrados.
- Confirmar que la 0039 (número del cruce de planes) es mayor que el último aplicado (debe ser 0038, M1 de la 7a):
  `select max(version) from supabase_migrations.schema_migrations;`

## 1. Aplicar
Pegar `saskesita/supabase/migrations/0039_avisame.sql` completo. Debe terminar en `COMMIT`.

## 2. Verificar (solo SELECT)
```sql
select to_regclass('public.avisame') is not null as tabla,
       to_regprocedure('public._premisa_aviso_pedido(public.avisos)') is not null as premisa_3f,
       to_regprocedure('public._render_aviso_pedido(public.avisos)') is not null as render_3f,
       (select count(*) from pg_trigger where tgname in ('trg_inventario_avisame', 'trg_avisos_avisame')) as triggers;
-- Esperado: t | t | t | 2
select has_table_privilege('anon', 'public.avisame', 'select') as anon_lee,
       has_function_privilege('anon', 'public.suscribir_avisame(text, uuid, text)', 'execute') as anon_suscribe,
       has_function_privilege('service_role', 'public.suscribir_avisame(text, uuid, text)', 'execute') as servidor;
-- Esperado: f | f | t
```

## 3. Registrar
```sql
insert into supabase_migrations.schema_migrations (version, name)
values ('0039', 'avisame') on conflict do nothing;
```

## 4. Después del merge
- `GET https://saskesitashop.com.mx/api/health` responde 200.
- «Avísame» (formulario y correos) existe solo con `pedido_confiable.activo = true` (encendido de la fase 3, S21): hasta entonces la ficha agotada dice «Agotado» y no recoge correos. Al encender, abre una ficha agotada y confirma que aparece el formulario «Avísame cuando vuelva» con su aviso de privacidad. Si la bandera se apaga después, las personas ya apuntadas conservan su aviso: nace descartado y se reintenta en la siguiente subida.
- Preventas (S22): sin la migración de la fase 5, `_avisame_comprable` devuelve `false` para `preventa_lugar` y `preventa_reabre` y no se manda nada; con ella, exige cierre futuro y lugares.
- Cerrar el PR #68 con el comentario «Integrado en la fase 4».

## Reversa
Pegar `docs/runbooks/0039-avisame.reversa.sql`. Después, revertir el merge del PR de la fase 4
(o desplegar la versión anterior): sin la tabla, el formulario «Avísame» respondería con error.
