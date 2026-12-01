# 0036 §E · Compensaciones, «Cancelar mi compra» y devoluciones: verificación y reversa

Fragmento para `docs/runbooks/0036-pedido-confiable.md` (3k). §E no se aplica sola: va dentro de la
0036 completa, en el Paso 1 de ese runbook, **después** del respaldo del Paso 0.1. Nada de aquí
escribe en producción salvo la reversa, que solo se corre si la 0036 se revierte.

## Verificación (solo SELECT), después de aplicar la 0036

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

## Reversa de §E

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
