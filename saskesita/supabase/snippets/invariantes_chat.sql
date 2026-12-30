-- Invariantes C1–C6 del chat (diseño 15.3; 0053). SOLO LECTURA.
-- Debe salir VACÍO. Cada fila es una conversación que rompe una regla: invariante, clave (el id de
-- la conversación) y detalle (con el id del mensaje cuando aplica). Quien la corre en una base
-- compartida filtra por sus conversaciones.
-- Va aparte de invariantes_pedido_confiable.sql: esa huella está fijada (prod/0036/ORIGEN.txt) y
-- fallaría en una base sin la 0053. La leen tests/helpers/invariantes.ts (violacionesChat) y la
-- simulación del mes (invariantesDelDia).
-- C1: un mensaje sin texto y sin fotos.
select 'C1'::text as invariante, m.conversacion_id::text as clave,
       'mensaje ' || m.id || ' sin texto y sin fotos' as detalle
  from public.mensajes m
 where m.texto = ''
   and not exists (select 1 from public.mensajes_fotos f where f.mensaje_id = m.id)
union all
-- C2: más de 50 fotos vivas en una conversación.
select 'C2', c.id::text, public._chat_fotos_vivas(c.id) || ' fotos vivas (tope 50)'
  from public.conversaciones c
 where public._chat_fotos_vivas(c.id) > 50
union all
-- C3: ultimo_mensaje_en o ultimo_autor distintos de los del último mensaje.
select 'C3', c.id::text,
       format('ultimo_mensaje_en %s y ultimo_autor %s; el último mensaje (%s) es de %s, de %s',
              c.ultimo_mensaje_en, c.ultimo_autor, u.id, u.autor, u.creado_en)
  from public.conversaciones c
  left join lateral (select m.id, m.autor, m.creado_en
                       from public.mensajes m
                      where m.conversacion_id = c.id
                      order by m.id desc
                      limit 1) u on true
 where c.ultimo_mensaje_en is distinct from u.creado_en
    or c.ultimo_autor is distinct from u.autor
union all
-- C4: lo «sin leer» de la tienda no es el que da _chat_sin_leer_desde.
select 'C4', c.id::text,
       format('tienda_sin_leer_desde %s; debería ser %s', c.tienda_sin_leer_desde,
              public._chat_sin_leer_desde(c.id, 'clienta', c.tienda_leyo_hasta))
  from public.conversaciones c
 where c.tienda_sin_leer_desde is distinct from public._chat_sin_leer_desde(c.id, 'clienta', c.tienda_leyo_hasta)
union all
-- C4: lo mismo del lado de la clienta.
select 'C4', c.id::text,
       format('clienta_sin_leer_desde %s; debería ser %s', c.clienta_sin_leer_desde,
              public._chat_sin_leer_desde(c.id, 'tienda', c.clienta_leyo_hasta))
  from public.conversaciones c
 where c.clienta_sin_leer_desde is distinct from public._chat_sin_leer_desde(c.id, 'tienda', c.clienta_leyo_hasta)
union all
-- C5: «sin contestar» con la conversación resuelta, con el último mensaje de la tienda o sin un
-- mensaje de la clienta de esa misma hora.
select 'C5', c.id::text,
       format('esperando_desde %s con estado %s y el último mensaje de %s', c.esperando_desde, c.estado, u.autor)
  from public.conversaciones c
  left join lateral (select m.autor
                       from public.mensajes m
                      where m.conversacion_id = c.id
                      order by m.id desc
                      limit 1) u on true
 where c.esperando_desde is not null
   and (c.estado <> 'abierta'
        or u.autor is distinct from 'clienta'
        or not exists (select 1 from public.mensajes m
                        where m.conversacion_id = c.id and m.autor = 'clienta'
                          and m.creado_en = c.esperando_desde))
union all
-- C6: un mensaje de más de 12 meses (dos días de holgura: el mantenimiento corre una vez al día).
select 'C6', m.conversacion_id::text, 'mensaje ' || m.id || ' del ' || m.creado_en || ' (más de 12 meses)'
  from public.mensajes m
 where m.creado_en < now() - interval '12 months 2 days'
order by 1, 2;
