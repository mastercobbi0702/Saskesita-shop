-- ============================================================================
-- Saskesita · 0052 · Corregir los datos de entrega de un pedido
-- (diseño 2026-12-23 «buscador, corrección y respaldo», Parte 2)
-- ----------------------------------------------------------------------------
-- Qué cambia y por qué:
-- - corregir_envio_pedido(p_pedido_id, p_datos, p_motivo), nueva: la
--   administradora corrige quién recibe, la calle, la ciudad, el estado, el
--   código postal, el teléfono y, en contra entrega, el punto de entrega de un
--   pedido que todavía no sale (inventario FX-05/0: antes había que editarlo
--   en Supabase). Solo esas claves de direccion_envio; las demás se quedan.
--   El teléfono cambia en pedidos.telefono y en direccion_envio. No cambia el
--   dinero (envio_costo, total), «Mis direcciones» ni los topes.
-- - Deja el antes y el después, con el motivo, en auditoria_pedidos
--   (CORREGIR_ENVIO); borra el render de los avisos pendientes del pedido (se
--   vuelven a armar con lo nuevo); descarta el envio_corregido que siguiera
--   pendiente y encola uno nuevo con el auditoria_id. El render no lleva la
--   dirección (regla de avisos, 0036): el trabajador la lee de la bitácora al
--   enviar (src/lib/avisos/entrega-corregida.ts).
-- - El comentario de pedidos.direccion_envio ya no dice «inmutable».
-- No redefine ninguna función: usa es_personal y _encolar_aviso (0036).
-- version_esquema() sigue en 36. Re-ejecutable.
-- Reversa: saskesita/supabase/reversa/reversa-0052.sql
-- Guía: docs/runbooks/antes-de-encender.md §0052
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if to_regprocedure('public.es_personal(public.rol_admin[])') is null
     or to_regprocedure('public._encolar_aviso(uuid,text,text,jsonb,text,timestamptz,timestamptz)') is null
     or to_regclass('public.auditoria_pedidos') is null
     or to_regclass('public.avisos') is null
     or not exists (select 1 from pg_attribute
                     where attrelid = 'public.pedidos'::regclass and attname = 'existencia_enviada_en'
                       and not attisdropped) then
    raise exception 'GUARDA_0052: falta es_personal, _encolar_aviso, avisos, auditoria_pedidos o pedidos.existencia_enviada_en (0017 y 0036)';
  end if;
  if to_regprocedure('public.buscar_pedidos_panel(text,integer)') is null then
    raise exception 'Falta la 0051 (buscar_pedidos_panel): aplícala antes';
  end if;
end $$;

-- 0052: nueva.
create or replace function public.corregir_envio_pedido(p_pedido_id uuid, p_datos jsonb, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_datos jsonb := coalesce(p_datos, '{}'::jsonb);
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_pe record;
  v_nombre text;
  v_calle text;
  v_ciudad text;
  v_estado text;
  v_cp text;
  v_tel_crudo text;
  v_telefono text;
  v_punto text;
  v_contra boolean;
  v_antes jsonb;
  v_dir jsonb;
  v_audit bigint;
begin
  if not public.es_personal('{administradora}'::public.rol_admin[]) then
    raise exception 'ROL_INSUFICIENTE';
  end if;

  select pe.id, pe.estado::text as estado, pe.metodo_pago::text as metodo_pago,
         pe.existencia_enviada_en, pe.direccion_envio, pe.telefono
    into v_pe
    from public.pedidos pe
   where pe.id = p_pedido_id and pe.eliminado_en is null
   for update;
  if not found then
    raise exception 'PEDIDO_INEXISTENTE';
  end if;

  -- Ya salió (o lo de existencia de un mixto ya se envió) o está cerrado.
  if v_pe.estado not in ('pendiente_pago', 'por_validar', 'pagado', 'preventa_anticipo', 'en_preparacion')
     or v_pe.existencia_enviada_en is not null then
    return jsonb_build_object('ok', false, 'error', 'ENTREGA_YA_NO_EDITABLE');
  end if;

  if jsonb_typeof(v_datos) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'DIRECCION_REQUERIDA');
  end if;
  v_nombre := btrim(coalesce(v_datos ->> 'nombre_destinatario', ''));
  v_calle := btrim(coalesce(v_datos ->> 'calle', ''));
  v_ciudad := btrim(coalesce(v_datos ->> 'ciudad', ''));
  v_estado := btrim(coalesce(v_datos ->> 'estado', ''));
  v_cp := btrim(coalesce(v_datos ->> 'cp', ''));
  if v_nombre = '' or v_calle = '' or v_ciudad = '' or v_cp = '' then
    return jsonb_build_object('ok', false, 'error', 'DIRECCION_REQUERIDA');
  end if;

  v_contra := v_pe.metodo_pago = 'contra_entrega';
  -- Teléfono de México: 10 dígitos, con o sin +52 / 521 (el criterio de crear_pedido, 0046).
  -- Vacío solo si el pedido no es contra entrega (la tienda coordina esa entrega por WhatsApp).
  v_tel_crudo := btrim(coalesce(v_datos ->> 'telefono', ''));
  if v_tel_crudo = '' then
    if v_contra then
      return jsonb_build_object('ok', false, 'error', 'TELEFONO_INVALIDO');
    end if;
    v_telefono := null;
  elsif regexp_replace(v_tel_crudo, '\D', '', 'g') !~ '^(521?)?[2-9][0-9]{9}$' then
    return jsonb_build_object('ok', false, 'error', 'TELEFONO_INVALIDO');
  else
    v_telefono := right(regexp_replace(v_tel_crudo, '\D', '', 'g'), 10);
  end if;

  if v_contra then
    if v_cp !~ '^39[3-9][0-9]{2}$' then
      return jsonb_build_object('ok', false, 'error', 'CONTRA_ENTREGA_FUERA_ZONA');
    end if;
    v_punto := btrim(coalesce(v_datos ->> 'punto_entrega', ''));
    -- Los 4 de los T&C (E), como devoluciones.punto_entrega (0036) y PUNTOS_ENTREGA_ACAPULCO.
    if v_punto not in ('Walmart Las Palmas Diamante (Colosio)', 'Zócalo de Acapulco',
                       'Galerías Acapulco', 'Galerías Diana') then
      return jsonb_build_object('ok', false, 'error', 'PUNTO_INVALIDO');
    end if;
  end if;

  if char_length(v_motivo) not between 5 and 500 then
    return jsonb_build_object('ok', false, 'error', 'MOTIVO_CORRECCION_INVALIDO');
  end if;

  -- Solo estas claves; las demás del snapshot se quedan como estaban.
  v_antes := coalesce(v_pe.direccion_envio, '{}'::jsonb);
  v_dir := v_antes || jsonb_build_object('nombre_destinatario', v_nombre, 'calle', v_calle,
                                         'ciudad', v_ciudad, 'estado', v_estado, 'cp', v_cp);
  if v_contra then
    v_dir := v_dir || jsonb_build_object('punto_entrega', v_punto);
  end if;
  v_dir := v_dir - 'telefono';
  if v_telefono is not null then
    v_dir := v_dir || jsonb_build_object('telefono', v_telefono);
  end if;

  -- El teléfono va aparte: el checkout deja "telefono": null en la dirección y una vieja puede no traer
  -- la clave. El de hoy es el de la dirección o, si no tiene, el del pedido (como lo pinta el panel).
  if (v_dir - 'telefono') = (v_antes - 'telefono')
     and v_telefono is not distinct from v_pe.telefono
     and v_telefono is not distinct from coalesce(v_antes ->> 'telefono', v_pe.telefono) then
    return jsonb_build_object('ok', true, 'sin_cambio', true);
  end if;

  update public.pedidos
     set direccion_envio = v_dir, telefono = v_telefono
   where id = p_pedido_id;

  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
  values ('pedidos', p_pedido_id, 'CORREGIR_ENVIO',
          jsonb_build_object('direccion_envio', v_pe.direccion_envio, 'telefono', v_pe.telefono),
          jsonb_build_object('direccion_envio', v_dir, 'telefono', v_telefono, 'motivo', v_motivo))
  returning id into v_audit;

  -- Lo pendiente se vuelve a armar con los datos nuevos (como corregir_correo_pedido, 0036).
  update public.avisos set render = null
   where pedido_id = p_pedido_id and enviado_en is null and descartado_en is null;
  -- Solo sale el aviso de la última corrección.
  update public.avisos set descartado_en = now(), ultimo_error = 'reemplazado'
   where pedido_id = p_pedido_id and tipo = 'envio_corregido'
     and enviado_en is null and descartado_en is null;
  perform public._encolar_aviso(
    p_pedido_id, 'envio_corregido', 'clienta', jsonb_build_object('auditoria_id', v_audit),
    'seg:' || p_pedido_id || ':envio_corregido:' || v_audit, now() + interval '24 hours');

  return jsonb_build_object('ok', true, 'auditoria_id', v_audit);
end;
$$;
revoke all on function public.corregir_envio_pedido(uuid, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.corregir_envio_pedido(uuid, jsonb, text) to authenticated;
comment on function public.corregir_envio_pedido(uuid, jsonb, text) is
  'Parte 2 (0052): la administradora corrige los datos de entrega de un pedido que todavía no sale; bitácora CORREGIR_ENVIO y aviso envio_corregido.';

comment on column public.pedidos.direccion_envio is
  'Snapshot JSON de la dirección de envío. Solo cambia con corregir_envio_pedido (0052), que deja el antes y el después en auditoria_pedidos (CORREGIR_ENVIO).';

notify pgrst, 'reload schema';
commit;
