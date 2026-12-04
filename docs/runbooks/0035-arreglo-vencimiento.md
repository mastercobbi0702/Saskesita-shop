# Aplicar 0035 · Arreglo urgente del vencimiento

Corrige que el proceso de cada hora cancele pedidos que ya tienen comprobante. Solo cambia una función, sin tocar datos. **Aplícalo antes de hacer merge del PR**: así el arreglo entra en vigor de inmediato y el repositorio queda igual a producción.

## 1. Antes: solo lectura

En el SQL Editor de producción (Supabase → SQL Editor → New query), ejecuta:

**a) Pedidos abiertos con comprobante que hoy corren riesgo de cancelarse**

```sql
select p.numero, p.estado, p.metodo_pago, p.creado_en,
       count(c.id) as comprobantes, max(c.subido_en) as ultimo_comprobante
  from public.pedidos p
  join public.pagos pg on pg.pedido_id = p.id and pg.estado = 'pendiente'
                      and pg.tipo = 'transferencia_manual'
  join public.comprobantes c on c.pago_id = pg.id
 where p.estado in ('pendiente_pago', 'por_validar')
 group by p.numero, p.estado, p.metodo_pago, p.creado_en
 order by p.creado_en;
```

**b) Guardar la definición actual (es la reversa)**

```sql
select pg_get_functiondef('public.liberar_reservas_vencidas()'::regprocedure);
```

Copia el resultado completo a un archivo `reversa-0035.sql` en tu computadora. Si no puedes copiar la celda completa, la misma definición está en `saskesita/supabase/migrations/0034_endurecimiento_auditoria.sql` (función `liberar_reservas_vencidas`).

## 2. Aplicar

1. Abre `saskesita/supabase/migrations/0035_arreglo_vencimiento.sql` del PR.
2. Copia **todo** su contenido en una consulta nueva y pulsa **Run**.

Debe terminar con «Success. No rows returned».

## 3. Verificar: solo lectura

```sql
select pg_get_functiondef('public.liberar_reservas_vencidas()'::regprocedure) like '%48 hours%'    as plazo_48h,
       pg_get_functiondef('public.liberar_reservas_vencidas()'::regprocedure) like '%comprobantes%' as respeta_comprobante,
       pg_get_functiondef('public.liberar_reservas_vencidas()'::regprocedure) like '%skip locked%'  as salta_bloqueados,
       has_function_privilege('anon', 'public.liberar_reservas_vencidas()', 'execute')               as anon_puede;
```

Esperado: `true | true | true | false`.

Después de la siguiente hora en punto, revisa la corrida del proceso automático:

```sql
select status, return_message, start_time
  from cron.job_run_details
 where jobid = (select jobid from cron.job where jobname = 'liberar-reservas-saskesita')
 order by start_time desc
 limit 3;
```

Esperado: `succeeded`. Los pedidos de la consulta 1a no deben aparecer cancelados.

Si la consulta no devuelve filas, el proceso de cada hora no existe en producción; el proceso diario de Vercel (todos los días a las 7:00 UTC, `/api/cron/liberar-reservas`) aplica la regla nueva igual.

## 4. Pedidos que ya se cancelaron teniendo comprobante: solo lectura

```sql
select p.numero, p.email, p.creado_en, p.cancelado_en, p.motivo_cancelacion,
       p.cancelado_en is null as lo_cancelo_el_proceso, p.credito_devuelto,
       count(c.id) as comprobantes, max(c.subido_en) as ultimo_comprobante
  from public.pedidos p
  join public.pagos pg on pg.pedido_id = p.id and pg.estado = 'pendiente'
                      and pg.tipo = 'transferencia_manual'
  join public.comprobantes c on c.pago_id = pg.id
 where p.estado = 'cancelado'
 group by p.numero, p.email, p.creado_en, p.cancelado_en, p.motivo_cancelacion,
          p.credito_devuelto
 order by p.creado_en desc;
```

Revisa solo los que tienen `lo_cancelo_el_proceso = true`; los demás los canceló una persona a propósito.

Para cada uno, revisa el comprobante en el panel (Validación de pagos).

- **Si el pago es real**, apruébalo. El sitio reactiva el pedido si todavía hay piezas y no se le devolvió saldo a favor ni cupón (`credito_devuelto = false`).
- **Si ya no hay piezas**, escríbele a la clienta para devolverle su pago.

## 5. Si algo sale mal (reversa)

Ejecuta en el SQL Editor el contenido de `reversa-0035.sql` (paso 1b). Vuelve exactamente a la regla anterior.

## 6. Después

1. Haz merge del PR.
2. Opcional, si usas la CLI de Supabase con el proyecto enlazado: registra la migración en el historial con `supabase migration repair --status applied 0035 --linked`, junto con la 0034 que quedó pendiente.
