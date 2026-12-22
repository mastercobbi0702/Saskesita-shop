-- 0036 · Encendido de «Pedido confiable» (spec pedido confiable §2.2; mapa §6).
--
-- Quién y cuándo: la usuaria, en el SQL Editor de producción, en el Paso 5 del runbook
-- docs/runbooks/0036-pedido-confiable.md. Antes: la tienda nueva en línea (/api/health con
-- "esquema": 36), las dos pruebas de correo enviadas, la versión de Términos publicada en
-- /panel/legales y, el mismo día, el Aviso de privacidad nuevo publicado ahí mismo: con
-- «Vigente desde el <la fecha que citan los Términos en la cláusula 15.1>», sin corchetes y
-- sin la línea de copias de seguridad (compuerta aviso_privacidad, que pide la 0050). El correo
-- y el WhatsApp de Configuración → Contacto, iguales a los del proveedor (contacto_proveedor).
-- Los días inhábiles oficiales cargados al menos 180 días adelante (festivos, B7 T9).
--
-- Qué hace, en UN bloque (o todo o nada):
--   1. Revisa las compuertas. Si falta algo, aborta con «ENCENDIDO_BLOQUEADO: …» y la lista
--      de lo que falta, y NO cambia nada.
--   2. Enciende el bono del 10 % y el detector de retrasos (A.1.4).
--   3. pedido_confiable = {activo: true, activado_en: now()}: desde aquí los avisos se encolan
--      pendientes, se apaga la transición de compatibilidad y programar_recordatorios trabaja.
--   4. Quita a anon y authenticated crear_pedido, consumir_rate_limit, obtener_pedido_publico y
--      crear_pago_saldo_preventa (la tienda nueva las llama con service role).
--   5. Quita la subida vieja de comprobantes: dos políticas de 0002 y una de 0014.
--   6. Encola el «¡Llegó!» de los saldos de preventa que esperan su aviso (clave act:<pago>).
--   7. Muestra un informe (la última consulta).
-- Re-ejecutable: si la tienda ya está encendida no cambia activado_en ni las banderas; solo
-- vuelve a quitar permisos y políticas (por si alguien re-aplicó la 0036).
-- Después: invalidar la etiqueta config de la tienda web (runbook, Paso 5).
-- Reversa: supabase/reversa/0036_desactivar.sql.

do $$
declare
  v_faltan text[] := '{}';
  v_v      jsonb;
  v_n      int;
  v_jobs   text[];
  v_dif    text[] := '{}';
  v_texto  text;
  v_pend   text;
  v_activa boolean;
  r        record;
begin
  -- 1 · Compuertas (solo lectura).
  if public.version_esquema() is distinct from 36 then
    v_faltan := array_append(v_faltan, 'version_esquema (debe ser 36)');
  end if;

  if not exists (select 1 from public.avisos a
                  where a.tipo = 'prueba' and a.datos ->> 'programado' = 'false'
                    and a.enviado_en is not null and a.descartado_en is null
                    and a.creado_en > now() - interval '24 hours') then
    v_faltan := array_append(v_faltan, 'prueba_inmediata (Configuración → «Enviar prueba», enviada en las últimas 24 h)');
  end if;
  if not exists (select 1 from public.avisos a
                  where a.tipo = 'prueba' and a.datos ->> 'programado' = 'true'
                    and a.enviado_en is not null and a.descartado_en is null
                    and a.creado_en > now() - interval '24 hours') then
    v_faltan := array_append(v_faltan, 'prueba_programada (Configuración → «Enviar prueba programada», enviada en las últimas 24 h)');
  end if;

  select array_agg(n order by n) into v_jobs
    from unnest(array['vencer-anticipos-saskesita', 'liberar-reservas-saskesita', 'recordatorios-saskesita',
                      'resumen-retrasos-saskesita', 'mantenimiento-saskesita', 'avisos-saskesita']) n
   where not exists (select 1 from cron.job j where j.jobname = n and j.active);
  if v_jobs is not null then
    v_faltan := array_append(v_faltan, 'jobs activos: faltan ' || array_to_string(v_jobs, ', '));
  end if;

  v_v := public._config('avisos');
  if not coalesce(case when jsonb_typeof(v_v -> 'correos_tienda') = 'array'
                       then jsonb_array_length(v_v -> 'correos_tienda') > 0 end, false) then
    v_faltan := array_append(v_faltan, 'correos_tienda (D5: Configuración → correos de la tienda)');
  end if;

  if not public._proveedor_completo(public._config('proveedor')) then
    v_faltan := array_append(v_faltan, 'proveedor (nombre, RFC, domicilio para reclamaciones, teléfono y correo)');
  end if;

  v_v := public._config('tarifas_envio_desde_4');
  if exists (select 1 from unnest(array['estafeta', 'fedex', 'correos']) p
              where not coalesce(case when jsonb_typeof(v_v -> p) = 'number'
                                      then (v_v ->> p)::numeric > 0 end, false)) then
    v_faltan := array_append(v_faltan, 'tarifas_envio_desde_4 (estafeta, fedex y correos con monto mayor a 0)');
  end if;

  v_v := public._config('tiempos_entrega');
  if exists (select 1 from unnest(array['estafeta', 'fedex', 'correos']) p
              where not coalesce(case when jsonb_typeof(v_v #> array['paqueteria', p, 'min']) = 'number'
                                       and jsonb_typeof(v_v #> array['paqueteria', p, 'max']) = 'number'
                                      then (v_v #>> array['paqueteria', p, 'min'])::numeric >= 0
                                       and (v_v #>> array['paqueteria', p, 'min'])::numeric
                                           <= (v_v #>> array['paqueteria', p, 'max'])::numeric end, false))
     or length(btrim(coalesce(v_v ->> 'acapulco', ''))) = 0 then
    v_faltan := array_append(v_faltan, 'tiempos_entrega (mínimo ≤ máximo por paquetería y el texto de Acapulco)');
  end if;

  v_v := public._config('datos_bancarios');
  if coalesce(v_v ->> 'clabe', '') = '012180001234567890' or not public._clabe_valida(v_v ->> 'clabe') then
    v_faltan := array_append(v_faltan, 'datos_bancarios (CLABE real y válida, no la de la semilla)');
  end if;

  -- Solo las preventas activas (mapa §6): una en borrador puede esperar su fecha (3j) y
  -- crear_pedido no vende lo que no está activo (y rechaza PREVENTA_SIN_FECHA, 3b).
  select count(*) into v_n from public.productos
   where es_preventa and estado = 'activo' and fecha_estimada_llegada is null;
  if v_n > 0 then
    v_faltan := array_append(v_faltan, 'preventas_sin_fecha: ' || v_n || ' (Productos → fecha estimada de llegada)');
  end if;

  -- A/H13 (T&C 3.5, «Cada ficha indica el país de origen del producto»): con la tienda
  -- encendida la 0046 ya no deja un producto activo sin país; los que ya existen se completan antes.
  select count(*) into v_n from public.productos
   where estado = 'activo' and coalesce(btrim(pais_origen), '') = '';
  if v_n > 0 then
    v_faltan := array_append(v_faltan, 'productos_sin_pais: ' || v_n || ' (Productos → país de origen)');
  end if;

  -- D/H05: los Términos y el Aviso citan el correo y el teléfono del proveedor; Contacto (pie,
  -- página de contacto, botones de WhatsApp y correos) debe dar los mismos. El WhatsApp lleva la
  -- lada (52) para wa.me: se comparan sus últimos 10 dígitos. Con el proveedor incompleto ya
  -- falta `proveedor` y esta no se revisa (una sola falla, una sola falta).
  if public._proveedor_completo(public._config('proveedor')) then
    v_v := coalesce(public._config('contacto'), '{}'::jsonb);
    if lower(btrim(coalesce(v_v ->> 'email', '')))
       is distinct from lower(btrim(coalesce(public._config('proveedor') ->> 'correo', ''))) then
      v_dif := array_append(v_dif, 'el correo de Contacto no es el del proveedor');
    end if;
    if right(regexp_replace(coalesce(v_v ->> 'whatsapp', ''), '[^0-9]', '', 'g'), 10)
       is distinct from regexp_replace(coalesce(public._config('proveedor') ->> 'telefono', ''), '[^0-9]', '', 'g') then
      v_dif := array_append(v_dif, 'el WhatsApp de Contacto no es el teléfono del proveedor');
    end if;
    if cardinality(v_dif) > 0 then
      v_faltan := array_append(v_faltan, 'contacto_proveedor: ' || array_to_string(v_dif, ' y ')
                                         || ' (Configuración → Contacto)');
    end if;
  end if;

  select t.texto into v_texto
    from public.terminos_versiones t
   order by t.publicado_en desc, string_to_array(t.version, '.')::int[] desc
   limit 1;
  -- Mismo criterio que pendientesDelBorrador (src/lib/config/fase3.ts): un corchete cuenta si trae
  -- 3 MAYÚSCULAS seguidas ([RFC], [VARIANTE B…], [VALIDAR…]) o una palabra de las notas del
  -- borrador, aunque empiece en minúscula ([El abogado decide…], [Dueña: …], [se quita si …]).
  select m[1] into v_pend
    from regexp_matches(v_texto, '\[[^\]\n]{1,200}\]?', 'g') as m
   where m[1] ~ '[A-ZÁÉÍÓÚÜÑ]{3,}'
      or m[1] ~* 'abogad|dueñ|variante|validar|b[oó]rr|se quita|criterio'
   limit 1;
  if v_texto is null then
    v_faltan := array_append(v_faltan, 'terminos (publica la versión revisada por el abogado en /panel/legales)');
  elsif v_pend is not null then
    v_faltan := array_append(v_faltan, 'terminos con texto entre corchetes pendiente: ' || left(v_pend, 60));
  end if;

  -- D/H07 (B6 T7): el Aviso de privacidad publicado, sin corchetes, con la fecha que citan los
  -- Términos (cláusula 15.1) y sin prometer copias de seguridad (E/P-14). Solo con Términos
  -- listos: la fecha sale de ellos (una sola falla, una sola falta).
  if v_texto is not null and v_pend is null then
    if to_regprocedure('public.pendientes_aviso_privacidad(boolean)') is null then
      v_faltan := array_append(v_faltan, 'aviso_privacidad: falta aplicar la migración 0050');
    else
      v_faltan := v_faltan || public.pendientes_aviso_privacidad(false);
    end if;
  end if;

  -- B7 T9 (M12): los plazos en días hábiles (T&C 2.5, 6.x y 8.1) saltan los días inhábiles
  -- oficiales (fijo); los propios de la administradora (agregar_dia_inhabil) no cargan el año.
  -- Cómo cargar el año siguiente: docs/runbooks/antes-de-encender.md, «Días inhábiles del año siguiente».
  if coalesce((select max(d.fecha) from public.dias_inhabiles d where d.fijo), '-infinity'::date)
     < current_date + 180 then
    v_faltan := array_append(v_faltan, 'festivos: carga los días inhábiles del año siguiente (public.dias_inhabiles)');
  end if;

  if cardinality(v_faltan) > 0 then
    raise exception 'ENCENDIDO_BLOQUEADO: %', array_to_string(v_faltan, ' · ')
      using hint = 'No se cambió nada. Resuelve lo que falta y vuelve a correr este archivo.';
  end if;

  -- 2 y 3 · Banderas (solo la primera vez).
  select coalesce((c.valor ->> 'activo')::boolean, false) into v_activa
    from public.configuracion c where c.clave = 'pedido_confiable' for update;
  if not coalesce(v_activa, false) then
    update public.configuracion
       set valor = valor || '{"bono_activo": true, "detector_retraso_activo": true}'::jsonb
     where clave = 'compensaciones_preventa';
    update public.configuracion
       set valor = valor || jsonb_build_object('activo', true, 'activado_en', now())
     where clave = 'pedido_confiable';
    -- Borrador legal §6, cambio 23: «Los anticipos no son reembolsables en efectivo»
    -- contradice L2 y A.3; se borra con el encendido y no vuelve con la desactivación.
    update public.configuracion
       set valor = valor - 'politica_preventa'
     where clave = 'textos_legales';
  end if;

  -- 4 · La tienda nueva llama estas funciones con service role (3g y 3h).
  revoke execute on function public.crear_pedido(jsonb) from public, anon, authenticated;
  revoke execute on function public.consumir_rate_limit(text, integer, integer) from public, anon, authenticated;
  revoke execute on function public.obtener_pedido_publico(text, text) from public, anon, authenticated;
  revoke execute on function public.crear_pago_saldo_preventa(uuid) from public, anon, authenticated;

  -- 5 · Los comprobantes entran solo por URL firmada (spec §5).
  drop policy if exists comprobantes_insert_propios on public.comprobantes;
  drop policy if exists comprobantes_select_propios on public.comprobantes;
  drop policy if exists comprobantes_insert_propio on storage.objects;

  -- 6 · Saldos de preventa que esperan el «¡Llegó!»: su plazo arranca con ese correo (3f, marcar_aviso).
  for r in
    select g.id, g.pedido_id
      from public.pagos g
      join public.pedidos pe on pe.id = g.pedido_id
     where g.concepto = 'saldo' and g.estado = 'pendiente' and g.cerrado_en is null
       and g.vence_en is null and g.monto > 0 and pe.estado = 'preventa_anticipo'
     order by g.creado_en
  loop
    -- Misma caducidad que el «¡Llegó!» de _paso_lista (3d).
    perform public._encolar_aviso(r.pedido_id, 'preventa_llego', 'clienta',
              jsonb_build_object('pago_id', r.id), 'act:' || r.id,
              now() + make_interval(days => public._plazo('liquidar_dias')::int));
  end loop;
end $$;

-- 7 · Informe. Es la última consulta: el SQL Editor muestra su resultado. Cópialo al runbook.
select x.orden, x.chequeo, x.valor from (
  select 1 as orden, 'pedido_confiable' as chequeo,
         (select c.valor::text from public.configuracion c where c.clave = 'pedido_confiable') as valor
  union all
  select 2, 'compensaciones_preventa',
         (select c.valor::text from public.configuracion c where c.clave = 'compensaciones_preventa')
  union all
  select 3, 'permisos (anon | authenticated; deben ser false)',
         (select string_agg(f || ': ' || has_function_privilege('anon', f::regprocedure, 'execute')
                            || ' | ' || has_function_privilege('authenticated', f::regprocedure, 'execute'), '; ' order by f)
            from unnest(array['public.crear_pedido(jsonb)', 'public.consumir_rate_limit(text,integer,integer)',
                              'public.obtener_pedido_publico(text,text)', 'public.crear_pago_saldo_preventa(uuid)']) f)
  union all
  select 4, 'políticas viejas que siguen (debe quedar vacío)',
         coalesce((select string_agg(p.schemaname || '.' || p.policyname, ', ') from pg_policies p
                    where p.policyname in ('comprobantes_insert_propios', 'comprobantes_select_propios',
                                           'comprobantes_insert_propio')), '')
  union all
  select 5, '«¡Llegó!» encolados por el encendido (act:)',
         (select count(*)::text from public.avisos a where a.clave_idem like 'act:%')
  union all
  select 6, 'avisos descartados con la tienda apagada (tipo=n)',
         (select coalesce(string_agg(t.tipo || '=' || t.n, ', ' order by t.tipo), '')
            from (select a.tipo, count(*) as n from public.avisos a where a.ultimo_error = 'inactivo' group by a.tipo) t)
  union all
  select 7, 'pedidos abiertos con un aviso a la clienta descartado (revisa y reenvía el enlace)',
         (select coalesce(string_agg(distinct pe.numero, ', '), '')
            from public.avisos a join public.pedidos pe on pe.id = a.pedido_id
           where a.ultimo_error = 'inactivo' and a.para = 'clienta'
             and pe.estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo', 'pagado',
                               'en_preparacion', 'enviado', 'en_reparto'))
  union all
  select 8, 'jobs', (select string_agg(j.jobname || ':' || j.active, ', ' order by j.jobid)
                       from cron.job j where j.jobname like '%-saskesita')
) x
order by x.orden;
