-- ============================================================================
-- Saskesita · 0048 · Postventa y dinero (plan «antes de encender», B4)
-- ----------------------------------------------------------------------------
-- Qué cambia y por qué (cada tarea del bloque amplía este mismo archivo; hay
-- una sola redefinición de cada función, marcada con `-- 0048:`):
-- - §1 · Objetos nuevos: columnas pedidos.regreso_pendiente_desde y
--   pedidos.existencia_entregada_en; descuento por daño en devoluciones
--   (descuento_dano, descuento_motivo, fotos_dano y lo que de verdad retuvo:
--   descuento_retenido_pago y descuento_retenido_saldo); bonificación aparte en
--   compensaciones (causa «bonificacion», bonificacion_supuesto); causa
--   «pago_incompleto» (T14, §10); motivo de rechazo «no_procede»; clave de configuración «devoluciones» (tope del
--   descuento, D1) y bucket privado «devoluciones» para las fotos del daño.
-- - §2 · Inventario (FX-06, P9): ajustar_inventario no recorta en silencio y
--   la bitácora guarda lo que de verdad se aplicó (D14). Cancelar en camino ya
--   no repone: se repone al registrar que el paquete volvió o no volvió
--   (registrar_regreso_paquete, paquetes_por_volver; D11). Lo mismo con lo de
--   existencia ya enviado de un mixto que espera la preventa (C/H8): no se
--   repone al cancelar y «Paquete por volver» muestra su guía.
-- - §3 · C/H17: cancelar_pedido_panel con causas cerradas (D9); en camino
--   solo la administradora; la nota interna nunca llega al correo; paquete
--   perdido: ella elige cómo recibir su dinero (D10). Un mixto con lo de existencia ya enviado se
--   cancela como en camino (C/H8) y, ya entregado eso, ya no se cancela.
-- - §4 · C/H3 y C/H8: recibir una devolución con descuento por daño
--   demostrable con fotos (D1, D2, D4, D5, D6); rechazo con «no_procede» y
--   regreso de las piezas a cargo de la tienda (D3); devolver la existencia
--   de un pedido mixto atrasado (existencia_entregada_en, D12, D13): solo
--   esas piezas, con 5 días hábiles desde que la clienta las recibió («Ya las
--   recibí» o marcar_existencia_entregada, función nueva del panel).
-- - §5 · C/H5: la bonificación es un pago aparte, fuera de la bolsa, de al
--   menos el 20 % y como máximo el 100 % de lo pagado (D8). La bolsa y su tope
--   cuentan además lo retenido por un descuento por daño (C/H3): no se devuelve
--   después.
-- - §9 · C/H9 y C/H10: los correos de cancelación dicen el saldo devuelto y
--   hasta cuándo vale (_render_aviso_pedido, saldos_devueltos) y listan las
--   compensaciones que nacieron con la cancelación, con sus opciones reales.
--   Las preventas que cancela el panel (cancelar_preventa_renglones) llevan
--   causa cerrada y etiqueta fija (T&C 6.10 y 6.11); su nota es interna.
-- - §10 · T14 (T&C 8.3, 4.7 y 9.2): lo que llegó en una ronda rechazada por
--   «monto incompleto» se guarda al rechazarla (comprobantes.recibido, columna
--   nueva; no depende del monto vigente del pago, que una revocación parcial
--   baja) y cuenta en R de _bolsa y en su tope (_recibido_sin_registrar), así
--   que toda cancelación lo devuelve. Al vencer el plazo nace la compensación
--   «pago_incompleto» (liberar_reservas_vencidas); si el pedido se reactiva
--   (4.7) se anula, y si ya se le devolvió se reactiva solo si lo recibido en
--   total menos lo devuelto cubre el pago (aprobar_revision,
--   RECIBIDO_YA_DEVUELTO). También compensan: la caída total del proveedor con
--   el primer pago incompleto, la revocación que deja solo lo de existencia
--   (_cancelar_renglones_preventa) y el saldo de preventa que vence
--   (_vencer_preventa: la pena de la 6.9 es sobre lo adelantado). Si una
--   revocación parcial deja un saldo que lo recibido ya cubre, el saldo se
--   liquida con eso y lo de más es un excedente. Lo recibido se ofrece antes
--   de lo demás, así no se come el saldo a favor aplicado. Toda aprobación de
--   un pago con «pago_incompleto» la anula si no se ha pagado (también tras
--   revertir la pena) y «registrar y compensar» no lo devuelve dos veces. Lo
--   que llega en otra ronda incompleta ya cancelado se ofrece en seguida
--   (trg_comprobantes_recibido_cancelado). Va antes de §5: _bolsa (SQL) la llama.
--   B4-bis T15: lo que llegó de un pago que se cierra sin aprobar (el cargo del envío
--   aparte, sobre todo) se ofrece al cerrarlo (trg_pagos_cerrado_recibido); al
--   reactivar, lo anulado queda en la bitácora (ANULAR_RECIBIDO) y la tienda recibe «no
--   lo transfieras» si ya estaba por transferir; la advertencia «no elijas» solo sale si
--   el pedido de verdad se reactiva (_pedido_reactivable); lo recibido de una ronda
--   posterior no baja si ya se ofreció (FALTANTE_INVALIDO); y una compensación manual
--   con el pedido vivo no toma lo recibido sin registrar de un pago que sigue abierto
--   (registrar_compensacion_manual; lo de un pago cerrado ya se ofreció y no se resta
--   dos veces). El correo de lo recibido de un cargo del envío aparte que venció dice
--   que hay un cargo nuevo (pago_cerrado_motivo en _render_aviso_pedido).
--   B4-bis T16: «registrar y compensar» (aprobar_revision) con el pedido abierto ya no cancela todo
--   si lo de existencia salió o se entregó (PEDIDO_ESTADO_NO_VALIDABLE, T&C 8.3); la bonificación
--   con piezas mide lo pagado por ellas (de una preventa sin liquidar, el anticipo), deja elegir
--   cuántas piezas de un renglón y, ya registrada, dice su monto y su base (§5.3).
-- - §11 · B4-bis T16 (T&C 10.7): cambiar de reembolso a saldo a favor ya no vuelve a correr el
--   bloque del retraso de _aplicar_eleccion (con el pedido entero cancelado daba
--   OPCION_NO_DISPONIBLE).
-- - §12 · B4-bis T17 (T&C 10.7): «Mi pedido» dice de cuánto sería el saldo a favor antes de
--   cambiar (_mi_pedido_compensaciones lleva credito). Además, en las secciones donde viven: la
--   etiqueta del retraso de _cancelar_renglones_preventa es neutral (T&C 6.11); el render de los
--   avisos lleva el supuesto de la bonificación (su recordatorio dice el motivo); y la nota de
--   más de 500 de registrar_bonificacion_pedido da NOTA_LARGA.
-- - §13 · B4-bis T18 (T&C 7.3, Política 5.1 y la Ayuda): reponer la pieza de una reclamación
--   (reponer_pieza, nueva; estado «repuesta» y columnas repuesta_en, reposicion_piezas,
--   reposicion_guia y reposicion_paqueteria en devoluciones). Saca la pieza del inventario con un
--   movimiento ligado al pedido, avisa a la clienta («reposicion_enviada») y no mueve dinero. En
--   las secciones donde viven: «Mi pedido» la muestra (_mi_pedido_cancelacion, §4.9) y una
--   reclamación repuesta ya no se compensa a mano (registrar_compensacion_manual, §10.9).
-- - B4-bis T18b (correcciones de la revisión de T15–T18), en las secciones donde viven: con el pedido
--   ya cancelado, una ronda posterior tampoco baja lo recibido (FALTANTE_INVALIDO en
--   _comprobantes_recibido, §10.0: toda cancelación ya lo ofreció); un paquete perdido ya repuesto no
--   se cancela también por «paquete perdido» (REPOSICION_HECHA en cancelar_pedido_panel, §3.1); la
--   bitácora de la bonificación guarda las piezas topadas en la cantidad del renglón (§5.3); la nota
--   de lo que llegó de un cargo del envío aparte que venció dice que hay un cargo nuevo
--   (_pagos_cerrado_recibido, §10.7); y el comentario de aprobar_revision (§10.3) nombra las salidas
--   que sí existen.
-- - B7 T4 (revisión; la encontró el mes simulado): la devolución PARCIAL recibida (con o sin
--   descuento) quita los puntos de las piezas devueltas (_recibir_devolucion, §4.1). El pedido sigue
--   entregado y el trigger de puntos no corría: la clienta se quedaba con ellos (0036 E7b: los
--   renglones cancelados no suman).
-- - B7-ter T1, en las secciones donde viven: liberar_reservas_vencidas recorre 24 h, hasta dos
--   veces, el plazo de un pago por transferencia cuyo recordatorio no salió (pausa de los avisos; T&C
--   4.2), y a la tercera cancela (D-c, §10.2); registrar_devolucion_panel devuelve
--   {devolucion_id, ya_existia} para que el panel diga que la solicitud ya existía (D-b, §4.6). Y
--   §14: anunciar_enlaces_pedidos_abiertos devuelve justo lo que encoló (6), y las fechas que
--   captura la dueña en marcar_devolucion_enviada y en la entrega en efectivo de
--   marcar_compensacion_transferida no pueden ser anteriores a la compra (D-a,
--   FECHA_ANTERIOR_AL_PEDIDO).
--   Revisión de B7-ter T1 (D-a): tampoco la hora del mensaje de registrar_devolucion_panel (decide
--   FUERA_DE_PLAZO, §4.6) ni la del reclamo de registrar_compensacion_manual (§10.9) y
--   registrar_bonificacion_pedido (§5.3). Y el motivo de un pedido cancelado tras recorrer su plazo
--   ya no dice «48 h» (§10.2).
-- - B7-ter T3, §14.4: la escritura directa del panel (_pedidos_escritura_directa) tampoco prepara
--   ni envía con saldo de preventa por liquidar (SALDO_PREVENTA_PENDIENTE).
-- Redefine (desde su definición vigente, copiada completa): ajustar_inventario
-- (0005), cancelar_pedido (0034), _bolsa, _compensaciones_tope,
-- solicitar_devolucion, confirmar_recibido, registrar_devolucion_panel,
-- marcar_devolucion_recibida, rechazar_devolucion, _mi_pedido_cancelacion,
-- _cancelar_renglones_preventa, _vencer_preventa, _pagos_guarda,
-- cancelar_preventa_renglones, registrar_compensacion_manual (0036; B4-bis T15),
-- _mi_pedido_compensaciones (0036; B4-bis T17), _render_aviso_pedido
-- (0036, renombrada en la 0039), _aplicar_eleccion (0046; B4-bis T16),
-- liberar_reservas_vencidas y aprobar_revision
-- (0047; dueña B3 en la §1.1 del plan: T14 las toma y la reversa-0048 las
-- restaura desde la 0047), anunciar_enlaces_pedidos_abiertos,
-- marcar_devolucion_enviada y marcar_compensacion_transferida (0036; B7-ter T1),
-- _pedidos_escritura_directa (0037; B7-ter T3).
-- registrar_devolucion_panel cambia lo que devuelve (de uuid a jsonb; B7-ter T1).
-- cancelar_pedido_panel cambia de firma (gana p_nota_interna) y
-- registrar_bonificacion se borra (la sustituye registrar_bonificacion_pedido,
-- §5.3). version_esquema() sigue en 36.
--
-- Reversa: supabase/reversa/reversa-0048.sql
-- Guía: docs/runbooks/antes-de-encender.md §0048
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  if public.version_esquema() < 36 then
    raise exception 'Falta la 0036 (version_esquema >= 36): aplícala antes';
  end if;
  -- El render de los avisos de pedido (0039 la renombró): §9 la redefine.
  if to_regprocedure('public._render_aviso_pedido(public.avisos)') is null then
    raise exception 'Falta _render_aviso_pedido (0039): aplícala antes';
  end if;
  -- La fila de preventas (0040): cancelar y devolver no la rompen.
  if to_regprocedure('public.repartir_fila(uuid,boolean,integer,text)') is null then
    raise exception 'Falta repartir_fila (0040): aplícala antes';
  end if;
  -- Las funciones que este bloque redefine con la misma firma.
  if to_regprocedure('public.ajustar_inventario(uuid,integer,text,text)') is null then
    raise exception 'Falta ajustar_inventario (0005): aplícala antes';
  end if;
  if to_regprocedure('public.cancelar_pedido(uuid,text)') is null then
    raise exception 'Falta cancelar_pedido (0034): aplícala antes';
  end if;
  if to_regprocedure('public._bolsa(uuid)') is null then
    raise exception 'Falta _bolsa (0036): aplícala antes';
  end if;
  if to_regprocedure('public._compensaciones_tope()') is null then
    raise exception 'Falta _compensaciones_tope (0036): aplícala antes';
  end if;
  if to_regprocedure('public.solicitar_devolucion(text,text,uuid,text,uuid[])') is null then
    raise exception 'Falta solicitar_devolucion (0036): aplícala antes';
  end if;
  if to_regprocedure('public.confirmar_recibido(text,text,uuid)') is null then
    raise exception 'Falta confirmar_recibido (0036): aplícala antes';
  end if;
  if to_regprocedure('public.registrar_devolucion_panel(uuid,text,text,timestamp with time zone,uuid[],text)') is null then
    raise exception 'Falta registrar_devolucion_panel (0036): aplícala antes';
  end if;
  if to_regprocedure('public.marcar_devolucion_recibida(uuid,text,text)') is null then
    raise exception 'Falta marcar_devolucion_recibida (0036): aplícala antes';
  end if;
  if to_regprocedure('public.rechazar_devolucion(uuid,text,text)') is null then
    raise exception 'Falta rechazar_devolucion (0036): aplícala antes';
  end if;
  if to_regprocedure('public._mi_pedido_cancelacion(uuid)') is null then
    raise exception 'Falta _mi_pedido_cancelacion (0036): aplícala antes';
  end if;
  -- T14 (§10): las que redefine partiendo de la 0036 y la 0047.
  if to_regprocedure('public._cancelar_renglones_preventa(uuid,uuid[],text,text)') is null then
    raise exception 'Falta _cancelar_renglones_preventa (0036): aplícala antes';
  end if;
  if to_regprocedure('public.liberar_reservas_vencidas()') is null then
    raise exception 'Falta liberar_reservas_vencidas (0047): aplícala antes';
  end if;
  if to_regprocedure('public.aprobar_revision(uuid,uuid[],numeric,text,text,date)') is null then
    raise exception 'Falta aprobar_revision (0047): aplícala antes';
  end if;
  if to_regprocedure('public._vencer_preventa(uuid,uuid)') is null then
    raise exception 'Falta _vencer_preventa (0036): aplícala antes';
  end if;
  if to_regprocedure('public._pagos_guarda()') is null then
    raise exception 'Falta _pagos_guarda (0036): aplícala antes';
  end if;
  if to_regprocedure('public.cancelar_preventa_renglones(uuid,uuid[],text,text)') is null then
    raise exception 'Falta cancelar_preventa_renglones (0036): aplícala antes';
  end if;
  -- B4-bis T15 (§10.9).
  if to_regprocedure('public.registrar_compensacion_manual(uuid,text,numeric,text[],text,timestamptz,uuid)') is null then
    raise exception 'Falta registrar_compensacion_manual (0036): aplícala antes';
  end if;
  -- B4-bis T16 (§11.1).
  if to_regprocedure('public._aplicar_eleccion(uuid,text,text,text,text,text,timestamptz)') is null then
    raise exception 'Falta _aplicar_eleccion (0046): aplícala antes';
  end if;
  -- B4-bis T17 (§12.1).
  if to_regprocedure('public._mi_pedido_compensaciones(uuid,boolean)') is null then
    raise exception 'Falta _mi_pedido_compensaciones (0036): aplícala antes';
  end if;
  -- cancelar_pedido_panel cambia de firma en §3: vale la de 4 argumentos
  -- (0036) o la de 5 (esta misma migración, si se corre otra vez).
  if to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb)') is null
     and to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)') is null then
    raise exception 'Falta cancelar_pedido_panel (0036): aplícala antes';
  end if;
  -- Las que el bloque llama sin redefinir (B2 las dejó así).
  if to_regprocedure('public.reponer_credito_pedido(uuid)') is null then
    raise exception 'Falta reponer_credito_pedido (0046): aplícala antes';
  end if;
  if to_regprocedure('public._caida_total(uuid,text,text)') is null then
    raise exception 'Falta _caida_total (0046): aplícala antes';
  end if;
  -- Guarda de cadena (R2): lo que dejó la 0047.
  if to_regprocedure('public._pago_sin_subida(uuid)') is null then
    raise exception 'Falta la 0047 (_pago_sin_subida): aplícala antes';
  end if;
end $$;

-- >>> 0048 §1 · Columnas, CHECKs, índice, configuración y bucket

-- T2 (D11): el pedido se canceló con el paquete en camino; la pieza sigue fuera
-- hasta que alguien registre si volvió (registrar_regreso_paquete, §2.3). La
-- escritura directa del personal no la toca (lista blanca de
-- _pedidos_escritura_directa, 0037).
alter table public.pedidos add column if not exists regreso_pendiente_desde timestamptz;

-- T10 (C/H8; D12): cuándo recibió la clienta lo de existencia de un pedido mixto
-- atrasado (A.1.1), que sigue esperando la preventa. Desde ahí corren sus 5 días
-- hábiles para devolver esas piezas (T&C 8.1). La fijan «Ya las recibí»
-- (confirmar_recibido, §4.7) o el panel (marcar_existencia_entregada, §4.8);
-- la escritura directa del personal no la toca (lista blanca de la 0037).
alter table public.pedidos add column if not exists existencia_entregada_en timestamptz;

-- T4 (C/H3; T&C 8.4 y 8.5): «solo podemos descontar el daño que podamos
-- demostrar». El descuento de una devolución va con su motivo y de 1 a 4 fotos
-- (D4): los tres o ninguno. Lo escribe solo _recibir_devolucion (§4.1).
alter table public.devoluciones
  add column if not exists descuento_dano numeric(10,2) check (descuento_dano > 0);
alter table public.devoluciones
  add column if not exists descuento_motivo text
    check (char_length(btrim(descuento_motivo)) between 10 and 300);
alter table public.devoluciones
  add column if not exists fotos_dano text[] check (cardinality(fotos_dano) between 1 and 4);
-- Lo que el descuento DE VERDAD retuvo y de dónde salió (D5: primero del saldo).
-- Puede ser menos que descuento_dano si la bolsa ya no alcanzaba. _bolsa (§5.1)
-- lo cuenta como comprometido: una devolución posterior del resto o una caída
-- del pedido no lo vuelven a devolver (I7).
alter table public.devoluciones
  add column if not exists descuento_retenido_pago numeric(10,2) check (descuento_retenido_pago >= 0);
alter table public.devoluciones
  add column if not exists descuento_retenido_saldo numeric(10,2) check (descuento_retenido_saldo >= 0);
alter table public.devoluciones drop constraint if exists chk_devoluciones_descuento_completo;
alter table public.devoluciones add constraint chk_devoluciones_descuento_completo
  check ((descuento_dano is null) = (descuento_motivo is null)
         and (descuento_dano is null) = (fotos_dano is null)
         and (descuento_dano is null) = (descuento_retenido_pago is null)
         and (descuento_dano is null) = (descuento_retenido_saldo is null)
         and descuento_retenido_pago + descuento_retenido_saldo <= descuento_dano);

-- T6 (C/H3; D2): una reclamación que no procede se rechaza con «no_procede» y la
-- explicación que lee la clienta. «pieza_usada» se queda solo para los datos
-- históricos: rechazar_devolucion (§4.4) ya no la acepta (va por descuento con
-- fotos, §4.1). Nombre real confirmado con \d public.devoluciones (0036:301).
alter table public.devoluciones drop constraint if exists devoluciones_motivo_rechazo_check;
alter table public.devoluciones add constraint devoluciones_motivo_rechazo_check
  check (motivo_rechazo in ('pieza_usada', 'incompleta', 'sin_empaque', 'no_procede'));

-- D1: tope del descuento por daño, en % del valor pagado de las piezas devueltas
-- (T&C 8.5 «A DEFINIR CON EL ABOGADO»: por eso es configurable, de 1 a 50). Clave
-- aparte: banderas_legales la sobrescribe guardarReglasLegalesAction con 2 llaves.
insert into public.configuracion (clave, valor)
values ('devoluciones', '{"descuento_dano_tope_pct": 20}')
on conflict (clave) do nothing;

-- D4: bucket privado de las fotos del daño, mismo patrón que «reembolsos»
-- (0036). Solo la administradora lee; nadie sube directo: el servidor firma la
-- subida. Ruta: <devolución>/<uuid>.<png|jpg|jpeg|webp>.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('devoluciones', 'devoluciones', false, 4194304,
        array['image/png','image/jpeg','image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists devoluciones_select_administradora on storage.objects;
create policy devoluciones_select_administradora on storage.objects
  for select to authenticated using (bucket_id = 'devoluciones' and public.es_administradora());

-- T8 (C/H5; T&C 9.4, LFPC 92 y 92 Ter; D8): la bonificación es una compensación
-- propia, causa «bonificacion», con su supuesto cerrado. Va fuera de la bolsa
-- (_bolsa y _compensaciones_tope, §5.1–§5.2) y solo la registra
-- registrar_bonificacion_pedido (§5.3). Nombre real del CHECK confirmado con
-- \d public.compensaciones (0036:314-316: las 10 causas de siempre).
-- T14 (T&C 4.6, 4.7 y 9.2): causa «pago_incompleto», lo que llegó en rondas de
-- «monto incompleto» de un pedido que se canceló por plazo (§10). No es una
-- cancelación de la tienda (9.1): sin bonificación.
alter table public.compensaciones
  drop constraint if exists compensaciones_causa_check,
  add constraint compensaciones_causa_check
    check (causa in ('proveedor','retraso','no_liquidado','pago_tardio','cancelacion_con_pago','excedente',
                     'revocacion','defecto','paqueteria','envio_no_prestado','bonificacion',
                     'pago_incompleto'));  -- 0048 (T14)
alter table public.compensaciones
  add column if not exists bonificacion_supuesto text
    check (bonificacion_supuesto in ('entrega_tardia','cancelacion_tienda','paqueteria','defecto'));
alter table public.compensaciones
  drop constraint if exists chk_compensaciones_bonificacion,
  add constraint chk_compensaciones_bonificacion
    check ((causa = 'bonificacion') = (bonificacion_supuesto is not null));
-- La misma bonificación (pedido, supuesto y fecha del reclamo) no se registra dos
-- veces; cancelada, el mismo reclamo se puede volver a registrar.
create unique index if not exists uq_compensaciones_bonificacion
  on public.compensaciones (pedido_id, bonificacion_supuesto, reclamado_en)
  where causa = 'bonificacion' and estado <> 'cancelada';

-- <<< 0048 §1

-- >>> 0048 §2 · Inventario sin recorte y regreso del paquete (FX-06, D11, D14)

-- §2.1 · Ajuste de inventario (vigente en 0005:328). Antes recortaba con
--        greatest(0, …) y la bitácora guardaba el delta PEDIDO, no el aplicado;
--        bajar de lo apartado chocaba con chk_inventario_reservado_lte_actual
--        (0017) y daba un error genérico. Ahora no recorta: rechaza con un
--        código claro y la bitácora guarda exactamente lo que se aplicó.
--        Sigue abierta a todo el personal (es_admin): la llegada de preventas
--        la llama como auxiliar (registrar_llegada_producto → repartir_fila,
--        0040:527). La pantalla y su acción son solo de administradora y
--        almacén (D14).
create or replace function public.ajustar_inventario(
  p_variante_id uuid, p_delta int, p_motivo text default 'ajuste', p_nota text default null)
returns jsonb
language plpgsql
security definer
-- 0048: search_path vacío y nombres calificados (era `public`).
set search_path = ''
as $$
declare
  v_actual    int;
  v_reservado int;
  v_nuevo     int;
  v_admin     uuid;
  v_mov       uuid;
begin
  if not public.es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  -- 0048: motivos manuales cerrados; venta_web solo la mueve el cobro.
  if p_motivo is null or p_motivo not in ('ajuste', 'reabasto', 'merma', 'venta_bazar') then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  -- 0048: distinto de cero, con tope, y el signo va con el motivo.
  if p_delta is null or p_delta = 0 or p_delta not between -9999 and 9999
     or (p_motivo = 'reabasto' and p_delta < 0)
     or (p_motivo in ('merma', 'venta_bazar') and p_delta > 0) then
    raise exception 'DELTA_INVALIDO';
  end if;

  -- 0048: se lee y se bloquea la fila antes de decidir (era un update directo).
  select i.stock_actual, i.stock_reservado into v_actual, v_reservado
    from public.inventario i
   where i.variante_id = p_variante_id
     for update;
  if not found then raise exception 'VARIANTE_INEXISTENTE'; end if;

  -- 0048: sin recorte silencioso (era greatest(0, stock_actual + p_delta)).
  v_nuevo := v_actual + p_delta;
  if v_nuevo < 0 then raise exception 'STOCK_INSUFICIENTE'; end if;
  if v_nuevo < v_reservado then raise exception 'STOCK_APARTADO'; end if;

  update public.inventario
     set stock_actual = v_nuevo, actualizado_en = now()
   where variante_id = p_variante_id;

  select ua.id into v_admin
    from public.usuarios_admin ua
   where ua.auth_user_id = (select auth.uid())
   limit 1;
  -- 0048: la bitácora guarda el delta APLICADO y la nota limpia, de 300 como máximo.
  insert into public.movimientos_inventario (variante_id, delta, motivo, usuario_admin_id, nota)
  values (p_variante_id, p_delta, p_motivo::public.motivo_movimiento, v_admin,
          left(nullif(btrim(p_nota), ''), 300))
  returning id into v_mov;

  -- 0048: se conserva la llave stock_actual; se agregan ok, stock_reservado y movimiento_id.
  return jsonb_build_object(
    'ok', true,
    'stock_actual', v_nuevo,
    'stock_reservado', v_reservado,
    'movimiento_id', v_mov);
end;
$$;
revoke all on function public.ajustar_inventario(uuid, int, text, text) from public, anon, authenticated;
grant execute on function public.ajustar_inventario(uuid, int, text, text) to authenticated;

-- §2.2 · cancelar_pedido: copia COMPLETA de la 0034 (0034:565-635), con los
--        cambios marcados «-- 0048:». Antes reponía SIEMPRE lo vendido, también
--        con el paquete en camino: la pieza volvía a venderse (y «Avísame»
--        avisaba) mientras seguía en la paquetería. En enviado o en reparto ya
--        no repone: deja la marca regreso_pendiente_desde y se repone al
--        registrar que el paquete volvió (§2.3; D11). Solo la llama _caida_total
--        (0046), y en camino solo llega desde cancelar_pedido_panel (§3).
--        _cancelar_pedido_interno (0046) no se toca: sus llamadores (la clienta
--        antes del envío y el retraso de preventa) nunca ven estados en camino.
--        T10 (C/H8): lo de existencia de un mixto atrasado que ya salió
--        (existencia_enviada_en, el pedido sigue esperando la preventa) también
--        está fuera: esas piezas no se reponen al cancelar y el pedido queda
--        con la marca; lo demás (la preventa liquidada) se repone como siempre.
--        _cancelar_pedido_interno tampoco las ve: la clienta no cancela todo con
--        lo de existencia fuera (SOLO_PREVENTA_CANCELABLE, 0036) y el retraso
--        solo cae completo si ya no queda nada de existencia vivo.
create or replace function public.cancelar_pedido(p_pedido_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_estado    public.estado_pedido;
  v_sostiene  boolean;
  v_en_camino boolean;  -- 0048
  v_ex_fuera  boolean;  -- 0048 (T10)
  v_ex_env    timestamptz;  -- 0048 (T10)
  v_cliente   uuid;
  v_saldo_ap  numeric;
  v_cupon     uuid;
  r           record;
begin
  if not public.es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  select estado, cliente_id, saldo_aplicado, cupon_id, existencia_enviada_en  -- 0048 (T10): existencia_enviada_en
    into v_estado, v_cliente, v_saldo_ap, v_cupon, v_ex_env
    from public.pedidos where id = p_pedido_id for update;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;

  if v_estado = 'cancelado' then
    return jsonb_build_object('ok', true, 'ya_cancelado', true);
  end if;

  -- 0048: con el paquete en camino la pieza está fuera; se repone cuando vuelva.
  v_en_camino := v_estado in ('enviado', 'en_reparto');
  -- 0048 (T10): lo de existencia que ya salió en un mixto que espera la preventa (el mismo
  --       criterio de _recibir_devolucion) y que nadie ha devuelto (renglón vivo).
  v_ex_fuera := v_ex_env is not null
    and v_estado in ('preventa_anticipo', 'por_validar', 'pagado', 'en_preparacion')
    and exists (select 1 from public.pedido_items i
                 where i.pedido_id = p_pedido_id and i.cancelado_en is null and not i.es_preventa);

  v_sostiene := v_estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo')
    and not exists (select 1 from public.pagos
                     where pedido_id = p_pedido_id
                       and estado in ('aprobado', 'rechazado'));
  if v_sostiene then
    for r in select variante_id, cantidad from public.pedido_items
             where pedido_id = p_pedido_id and es_preventa = false and variante_id is not null
    loop
      perform 1 from public.inventario where variante_id = r.variante_id for update;
      update public.inventario
        set stock_reservado = greatest(0, stock_reservado - r.cantidad), actualizado_en = now()
        where variante_id = r.variante_id;
    end loop;
  end if;

  -- Repone lo vendido (neto venta_web menos reposiciones previas).
  -- 0048: ya no SIEMPRE: en camino lo hace registrar_regreso_paquete (§2.3).
  if not v_en_camino then
    for r in
      select mi.variante_id,
             -sum(mi.delta) filter (where mi.motivo = 'venta_web')
               - coalesce(sum(mi.delta) filter (where mi.motivo = 'ajuste'
                   and mi.nota = 'reposicion_cancelacion'), 0)
               -- 0048 (T10): menos lo de existencia que sigue fuera (vuelve con registrar_regreso_paquete).
               - case when v_ex_fuera
                      then coalesce((select sum(i.cantidad) from public.pedido_items i
                                      where i.pedido_id = p_pedido_id and i.variante_id = mi.variante_id
                                        and i.cancelado_en is null and not i.es_preventa), 0)
                      else 0 end as a_reponer
        from public.movimientos_inventario mi
        where mi.pedido_id = p_pedido_id and mi.variante_id is not null
        group by mi.variante_id
    loop
      if coalesce(r.a_reponer, 0) > 0 then
        perform 1 from public.inventario where variante_id = r.variante_id for update;
        update public.inventario
          set stock_actual = stock_actual + r.a_reponer, actualizado_en = now()
          where variante_id = r.variante_id;
        insert into public.movimientos_inventario(variante_id, delta, motivo, pedido_id, nota)
          values (r.variante_id, r.a_reponer, 'ajuste', p_pedido_id, 'reposicion_cancelacion');
      end if;
    end loop;
  end if;  -- 0048

  -- 0034: DEVOLVER el crédito que la clienta puso al crear el pedido (idempotente).
  perform public.reponer_credito_pedido(p_pedido_id);

  update public.pedidos
     set estado = 'cancelado',
         motivo_cancelacion = nullif(btrim(coalesce(p_motivo, '')), ''),
         cancelado_por = auth.uid(),
         cancelado_en = now(),
         -- 0048: el paquete por volver (en el mismo update que cancela).
         -- 0048 (T10): también lo de existencia que ya salió.
         regreso_pendiente_desde = case when v_en_camino or v_ex_fuera then now() else regreso_pendiente_desde end
   where id = p_pedido_id;

  return jsonb_build_object('ok', true);
end;
$$;
-- Igual que 0037:40: solo la llaman las funciones del servidor (como postgres).
revoke all on function public.cancelar_pedido(uuid, text) from public, anon, authenticated;
grant execute on function public.cancelar_pedido(uuid, text) to service_role;

-- §2.3 · registrar_regreso_paquete (nueva, D11): el personal que recibe el
--        paquete (administradora, auxiliar o almacén) registra si volvió.
--        - Volvió: por variante repone lo que salió con este pedido y no ha
--          vuelto: −(venta_web + baja «en_camino_cancelado» de contra entrega)
--          − lo ya repuesto («reposicion_cancelacion»). Movimiento «ajuste» con
--          quién lo registró; si el disponible pasa de 0, «Avísame» avisa
--          (trigger de la 0039).
--        - No volvió: no toca el inventario (si la pieza le llegó a la clienta,
--          el cobro va por fuera y la nota lo documenta).
--        En los dos casos borra la marca y deja REGRESO_PAQUETE en la bitácora.
--        Repetirlo responde ya_registrado sin reponer otra vez.
create or replace function public.registrar_regreso_paquete(p_pedido_id uuid, p_volvio boolean, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nota   text := btrim(coalesce(p_nota, ''));
  v_ped    public.pedidos;
  v_admin  uuid;
  v_piezas int := 0;
  r        record;
begin
  if not public.es_personal('{administradora,auxiliar,almacen}') then raise exception 'ROL_INSUFICIENTE'; end if;
  if p_volvio is null then raise exception 'MOTIVO_INVALIDO'; end if;
  -- 0048 (T13, C/H15): la nota mal escrita tiene su propio código, que dice qué falta.
  if char_length(v_nota) not between 5 and 300 then raise exception 'NOTA_REGRESO_INVALIDA'; end if;

  v_ped := public._bloquear_pedido(p_pedido_id);
  if v_ped.id is null then raise exception 'PEDIDO_INEXISTENTE'; end if;
  if v_ped.regreso_pendiente_desde is null then
    if exists (select 1 from public.auditoria_pedidos a
                where a.tabla = 'pedidos' and a.registro_id = p_pedido_id and a.accion = 'REGRESO_PAQUETE') then
      return jsonb_build_object('ok', true, 'ya_registrado', true);
    end if;
    raise exception 'REGRESO_NO_PENDIENTE';
  end if;

  if p_volvio then
    select ua.id into v_admin
      from public.usuarios_admin ua
     where ua.auth_user_id = (select auth.uid())
     limit 1;
    -- La misma cuenta que paquetes_por_volver (§2.4).
    for r in
      select mi.variante_id,
             (- coalesce(sum(mi.delta) filter (where mi.motivo = 'venta_web'
                   or (mi.motivo = 'ajuste' and mi.nota = 'en_camino_cancelado')), 0)
              - coalesce(sum(mi.delta) filter (where mi.motivo = 'ajuste'
                   and mi.nota = 'reposicion_cancelacion'), 0))::int as a_reponer
        from public.movimientos_inventario mi
       where mi.pedido_id = p_pedido_id and mi.variante_id is not null
       group by mi.variante_id
       order by mi.variante_id
    loop
      continue when r.a_reponer <= 0;
      perform 1 from public.inventario where variante_id = r.variante_id for update;
      continue when not found;
      update public.inventario
         set stock_actual = stock_actual + r.a_reponer, actualizado_en = now()
       where variante_id = r.variante_id;
      insert into public.movimientos_inventario(variante_id, delta, motivo, usuario_admin_id, pedido_id, nota)
      values (r.variante_id, r.a_reponer, 'ajuste', v_admin, p_pedido_id, 'reposicion_cancelacion');
      v_piezas := v_piezas + r.a_reponer;
    end loop;
  end if;

  update public.pedidos set regreso_pendiente_desde = null where id = p_pedido_id;
  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
  values ('pedidos', p_pedido_id, 'REGRESO_PAQUETE',
          jsonb_build_object('regreso_pendiente_desde', v_ped.regreso_pendiente_desde),
          jsonb_build_object('volvio', p_volvio, 'nota', v_nota, 'piezas', v_piezas));

  return jsonb_build_object('ok', true, 'ya_registrado', false, 'volvio', p_volvio, 'piezas', v_piezas);
end;
$$;
revoke all on function public.registrar_regreso_paquete(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.registrar_regreso_paquete(uuid, boolean, text) to authenticated;

-- §2.4 · paquetes_por_volver (nueva): los pedidos cancelados en camino cuyo
--        regreso falta registrar, del más viejo al más nuevo. `piezas` es lo
--        que «Ya volvió» devolvería al inventario (la cuenta de §2.3). T10: en
--        un mixto cancelado con lo de existencia fuera, la guía es la de ese
--        paquete (guia_existencia; la del pedido no existe todavía).
create or replace function public.paquetes_por_volver()
returns table(pedido_id uuid, numero text, cancelado_en timestamptz,
              regreso_pendiente_desde timestamptz, guia text, piezas int)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.es_personal('{administradora,auxiliar,almacen}') then raise exception 'ROL_INSUFICIENTE'; end if;
  return query
    select p.id, p.numero, p.cancelado_en, p.regreso_pendiente_desde,
           coalesce(p.guia_tracking, p.guia_existencia),  -- T10
           coalesce((select sum(x.a_reponer)
                       from (select (- coalesce(sum(mi.delta) filter (where mi.motivo = 'venta_web'
                                         or (mi.motivo = 'ajuste' and mi.nota = 'en_camino_cancelado')), 0)
                                     - coalesce(sum(mi.delta) filter (where mi.motivo = 'ajuste'
                                         and mi.nota = 'reposicion_cancelacion'), 0)) as a_reponer
                               from public.movimientos_inventario mi
                              where mi.pedido_id = p.id and mi.variante_id is not null
                              group by mi.variante_id) x
                      where x.a_reponer > 0), 0)::int
      from public.pedidos p
     where p.regreso_pendiente_desde is not null
     order by p.regreso_pendiente_desde, p.id;
end;
$$;
revoke all on function public.paquetes_por_volver() from public, anon, authenticated;
grant execute on function public.paquetes_por_volver() to authenticated;

-- <<< 0048 §2

-- >>> 0048 §3 · Cancelar desde el panel con causas cerradas (C/H17, D9, D10)

-- §3.1 · cancelar_pedido_panel: copia COMPLETA de la 0036 (0036:2535-2711),
--        con los cambios marcados «-- 0048:». Cambia de firma: gana
--        p_nota_interna, así que primero se borra la de 4 argumentos.
--        - p_motivo ya no es texto libre (salía tal cual en el correo
--          «Cancelamos tu pedido»): es una causa cerrada de T&C 9.1 o 7.3/7.4,
--          y al pedido y al correo llega una etiqueta fija (D9).
--        - Antes del envío: danada_antes_envio o error_inventario. En camino
--          (enviado, en_reparto): paquete_perdido (7.3, la clienta eligió
--          cancelar; el reembolso lo elige con ofrecer_eleccion; D10) o paquete_regreso (7.4). La causa del proveedor va
--          por la zona Preventa (cancelar_preventa_renglones).
--        - En camino cancela solo la administradora, aunque no haya pagos
--          (R = 0), y siempre con la constancia de lo que eligió la clienta.
--        - La nota interna va solo a auditoria_pedidos (CANCELAR_PANEL).
--        - compensacion_ofrecida lleva datos.causa_cancelacion (la plantilla
--          agrega la bonificación de T&C 9.4 según la causa).
--        - Contra entrega en camino sin cobro (T2 §3): además de soltar lo
--          apartado, la pieza que salió deja de contar en stock_actual
--          (ajuste «en_camino_cancelado»); vuelve al registrar el regreso.
--        - La constancia de lo que eligió la clienta queda en la bitácora
--          (datos_despues.constancia) siempre que se capturó, también sin
--          compensación (R = 0) y con «ofrecer_eleccion» (D10).
--        - Dinero de una ronda rechazada por «monto incompleto» en un pago sin
--          aprobar: con él, cancela solo la administradora y la bitácora anota
--          cuánto llegó (recibido_sin_registrar). T14 (§10): ya está en R de
--          _bolsa (_recibido_sin_registrar), así que la compensación de abajo
--          se lo ofrece a la clienta (reembolso o saldo a favor).
--        - T10 (C/H8): en un mixto atrasado con lo de existencia ya enviado
--          (sigue esperando la preventa), esas piezas están en camino: solo
--          valen las causas 7.3 y 7.4, con las mismas reglas, y cancelar_pedido
--          (§2.2) no las repone hasta que vuelvan. Ya entregadas
--          (existencia_entregada_en), no se cancela desde aquí, igual que un
--          entregado: esas piezas van por la devolución y la preventa por la
--          zona Preventa o por la cancelación de la clienta (T&C 8.2). Con una
--          revocación de esas piezas solicitada tampoco (DEVOLUCION_ABIERTA):
--          cancelado el pedido, _recibir_devolucion ya no la recibe y quedaría
--          abierta para siempre en Reembolsos; primero se recibe o se rechaza.
--        - B4-bis T18b (T&C 7.3): un paquete perdido que ya se repuso con otra pieza
--          (reponer_pieza, §13) no se cancela también por «paquete perdido»:
--          REPOSICION_HECHA. La compensación manual queda libre a propósito: es la
--          salida, con constancia, si la pieza nueva también se pierde.
drop function if exists public.cancelar_pedido_panel(uuid, text, text, jsonb);
create or replace function public.cancelar_pedido_panel(
  p_pedido_id uuid,
  p_motivo text,
  p_destino text default 'ofrecer_eleccion',
  p_constancia jsonb default null,
  p_nota_interna text default null)  -- 0048: argumento nuevo
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ped      record;
  v_b        record;
  v_causa    text := btrim(coalesce(p_motivo, ''));  -- 0048: código cerrado (era v_motivo, texto libre)
  v_etiqueta text;                                    -- 0048: lo que llega a la clienta
  v_nota_int text := nullif(btrim(coalesce(p_nota_interna, '')), '');  -- 0048
  v_en_camino boolean;                                -- 0048
  v_ex_fuera boolean;                                 -- 0048 (T10)
  v_admin    uuid;                                    -- 0048
  v_actual   int;                                     -- 0048
  v_reserv   int;                                     -- 0048
  v_libera   int;                                     -- 0048
  v_baja     int;                                     -- 0048
  v_c        jsonb := coalesce(p_constancia, '{}'::jsonb);
  v_nota     text := btrim(coalesce(p_constancia->>'nota', ''));
  v_ref      text := btrim(coalesce(p_constancia->>'referencia', ''));
  v_clabe    text := btrim(coalesce(p_constancia->>'clabe', ''));
  v_hoy      date := (now() at time zone 'America/Mexico_City')::date;
  v_fecha    date;
  v_eleccion boolean;
  v_comp     uuid;
  v_disp     timestamptz;
  v_medio    text;
  v_parcial  numeric;                                 -- 0048: llegó en rondas de «monto incompleto»
  r          record;
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;
  -- 0048: etiqueta fija por causa (D9); una causa desconocida no tiene etiqueta.
  v_etiqueta := case v_causa
    when 'danada_antes_envio' then 'Tu pieza se dañó o se perdió antes de enviártela.'
    when 'error_inventario'   then 'Tuvimos un error de inventario: la pieza ya no estaba disponible.'
    -- 0048 (T13): sin «elegiste el reembolso»; con ofrecer_eleccion ella elige después y
    -- con R = 0 (contra entrega sin cobro) no hay nada que reembolsar.
    when 'paquete_perdido'    then 'La paquetería perdió o dañó tu paquete y elegiste cancelar.'
    when 'paquete_regreso'    then 'Tu paquete regresó a la tienda y elegiste cancelar.'
  end;
  -- 0048: sustituye la regla de 5 a 500 caracteres del motivo libre; la nota interna, de 0 a 500.
  if v_etiqueta is null
     or p_destino is null
     or p_destino not in ('ofrecer_eleccion', 'reembolso', 'credito', 'fuera_del_sitio') then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  -- 0048 (T13): la nota larga tiene su propio código (antes salía como MOTIVO_INVALIDO).
  if char_length(coalesce(v_nota_int, '')) > 500 then raise exception 'NOTA_INTERNA_LARGA'; end if;

  -- Locks (§3.6): los pagos pendientes y luego el pedido.
  perform 1 from public.pagos
   where pedido_id = p_pedido_id and estado = 'pendiente'
   order by id for update;
  select id, estado, metodo_pago,
         existencia_enviada_en, existencia_entregada_en  -- 0048 (T10)
    into v_ped
    from public.pedidos where id = p_pedido_id for update;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;
  if v_ped.estado = 'cancelado' then
    return jsonb_build_object('ok', true, 'ya_cancelado', true);
  end if;
  -- Un entregado solo se cancela al recibir la devolución (T20, 3e).
  if v_ped.estado = 'entregado' then raise exception 'PEDIDO_ESTADO_NO_VALIDABLE'; end if;

  -- 0048 (T10): lo de existencia que ya salió en un mixto que espera la preventa (el criterio
  --       de cancelar_pedido, §2.2). Ya entregado, como un entregado: va por la devolución.
  v_ex_fuera := v_ped.existencia_enviada_en is not null
    and v_ped.estado in ('preventa_anticipo', 'por_validar', 'pagado', 'en_preparacion')
    and exists (select 1 from public.pedido_items i
                 where i.pedido_id = p_pedido_id and i.cancelado_en is null and not i.es_preventa);
  if v_ex_fuera and v_ped.existencia_entregada_en is not null then
    raise exception 'PEDIDO_ESTADO_NO_VALIDABLE';
  end if;

  -- 0048: cada causa vale solo en su momento (T&C 9.1 antes del envío; 7.3 y 7.4 en camino).
  -- 0048 (T10): lo de existencia en camino también es «en camino».
  v_en_camino := v_ped.estado in ('enviado', 'en_reparto') or v_ex_fuera;
  if v_en_camino <> (v_causa in ('paquete_perdido', 'paquete_regreso')) then
    raise exception 'CAUSA_NO_APLICA';
  end if;
  -- 0048: en camino solo la administradora, aunque no haya nada pagado (R = 0).
  if v_en_camino and not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- 0048 (T18b; T&C 7.3 «tú eliges: reposición de la pieza […] o reembolso»): un paquete perdido que ya
  --       se repuso con otra pieza (reponer_pieza, §13) no se cancela también por «paquete perdido». Si la
  --       pieza nueva también se perdió, la salida es la compensación manual con su constancia
  --       (registrar_compensacion_manual, a propósito libre).
  if v_causa = 'paquete_perdido'
     and exists (select 1 from public.devoluciones dv
                  where dv.pedido_id = p_pedido_id and dv.tipo = 'paquete_perdido'
                    and dv.estado = 'repuesta') then
    raise exception 'REPOSICION_HECHA';
  end if;
  -- 0048 (T10): una revocación de lo de existencia solicitada se resuelve antes (recibirla
  --       compensa esas piezas; cancelado el pedido ya no se podría recibir ni cerrar).
  --       El candado del pedido (arriba) la serializa con solicitar_devolucion.
  if v_ex_fuera and exists (select 1 from public.devoluciones dv
                             where dv.pedido_id = p_pedido_id and dv.tipo = 'revocacion'
                               and dv.estado = 'solicitada') then
    raise exception 'DEVOLUCION_ABIERTA';
  end if;

  if exists (select 1
               from public.comprobantes c
               join public.pagos pg on pg.id = c.pago_id
              where pg.pedido_id = p_pedido_id and pg.estado = 'pendiente'
                and c.estado_revision = 'en_revision') then
    raise exception 'COMPROBANTE_POR_REVISAR';
  end if;

  -- 0048: la constancia (A.5, COH-21) se evalúa una vez; antes solo dentro del destino.
  begin
    v_fecha := (v_c->>'fecha')::date;
  exception when others then
    v_fecha := null;
  end;
  v_eleccion := coalesce(v_c->>'medio', '') in ('whatsapp', 'correo')
    and v_fecha is not null and v_fecha <= v_hoy
    and v_c->'telefono_coincide' = 'true'::jsonb
    and char_length(v_nota) between 5 and 500;
  -- 0048: en camino se cancela solo con lo que eligió la clienta (7.3 reembolso, 7.4 cancelar).
  if v_en_camino and not v_eleccion then
    raise exception 'CONSTANCIA_REQUERIDA';
  end if;

  -- 0048: lo que ya transfirió la clienta en un pago sin aprobar, según la regla
  -- única de «lo que falta» (src/lib/mi-pedido/reglas.ts, rondaConFaltante): por
  -- pago, la ronda rechazada más reciente con faltante; de ella, lo que llegó.
  -- 0048 (T14): la cuenta vive en _recibido_sin_registrar (§10.1: comprobantes.recibido,
  -- fijado al rechazar); va a la bitácora.
  v_parcial := public._recibido_sin_registrar(p_pedido_id);

  -- Bp de la caída total (ofertas de retraso sin efecto y sin lo que retuvo L2).
  -- 0048 (T14): R ya trae lo recibido de un pago incompleto (_bolsa, §5.1).
  select * into v_b from public._bolsa_caida(p_pedido_id);
  -- 0048: con dinero recibido (también el de un pago incompleto), solo la administradora.
  if (v_b.r > 0 or v_parcial > 0) and not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  select public.reembolso_por(p) into v_medio from public.pedidos p where p.id = p_pedido_id;  -- D12

  -- LFPC 92 (A.5, COH-21): reembolso o saldo a favor solo con la elección de la
  -- clienta registrada; sin ella, el único destino es ofrecer_eleccion.
  if v_b.bp > 0 and p_destino <> 'ofrecer_eleccion' then
    -- 0048: v_fecha y v_eleccion ya se calcularon arriba.
    if (p_destino = 'credito' and not v_eleccion)
       or (p_destino = 'reembolso'
           and not (v_eleccion
                    and (v_medio = 'mercadopago'  -- D12: se devuelve por Mercado Pago, sin CLABE
                         or (public._clabe_valida(v_clabe)
                             and char_length(btrim(coalesce(v_c->>'titular', ''))) between 3 and 120
                             and char_length(btrim(coalesce(v_c->>'banco', ''))) between 2 and 60))))
       or (p_destino = 'fuera_del_sitio'
           and not (char_length(v_nota) between 5 and 500 and char_length(v_ref) between 3 and 120)) then
      raise exception 'CONSTANCIA_REQUERIDA';
    end if;
  end if;

  -- Contra entrega de legado ya en logística y sin cobrar (#1005): cancelar_pedido
  -- solo libera la reserva en estados abiertos, así que se libera aquí.
  if v_ped.metodo_pago = 'contra_entrega'
     and v_ped.estado in ('en_preparacion', 'enviado', 'en_reparto')
     and not exists (select 1 from public.pagos
                      where pedido_id = p_pedido_id and estado = 'aprobado') then
    select ua.id into v_admin  -- 0048: quién dio la baja (bitácora del inventario)
      from public.usuarios_admin ua
     where ua.auth_user_id = (select auth.uid())
     limit 1;
    for r in
      select variante_id, sum(cantidad)::int as cantidad
        from public.pedido_items
       where pedido_id = p_pedido_id and es_preventa = false and variante_id is not null
       group by variante_id
       order by variante_id
    loop
      -- 0048: se lee y se bloquea la fila (era perform … for update).
      select stock_actual, stock_reservado into v_actual, v_reserv
        from public.inventario where variante_id = r.variante_id for update;
      if not found then continue; end if;
      v_libera := least(r.cantidad, v_reserv);  -- igual que greatest(0, stock_reservado - cantidad)
      -- 0048 (T2 §3): en camino la pieza está fuera; deja de contar hasta que vuelva.
      -- Nunca por debajo de lo que sigue apartado para otros (chk de la 0017).
      v_baja := case when v_en_camino
                     then least(r.cantidad, v_actual - (v_reserv - v_libera)) else 0 end;
      update public.inventario
         set stock_reservado = v_reserv - v_libera,
             stock_actual = v_actual - v_baja,  -- 0048
             actualizado_en = now()
       where variante_id = r.variante_id;
      if v_baja > 0 then  -- 0048: la bitácora guarda lo aplicado
        insert into public.movimientos_inventario(variante_id, delta, motivo, usuario_admin_id, pedido_id, nota)
        values (r.variante_id, -v_baja, 'ajuste', v_admin, p_pedido_id, 'en_camino_cancelado');
      end if;
    end loop;
  end if;

  perform public._caida_total(p_pedido_id, 'panel', v_etiqueta);  -- 0048: la etiqueta fija, no el texto libre

  -- 0048: la causa y la nota interna quedan en la bitácora; la nota nunca llega a la clienta.
  -- También la constancia de lo que eligió la clienta (D10; en camino siempre la hay) y lo
  -- que llegó en rondas de «monto incompleto» (0048, T14: la compensación ya lo incluye).
  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
  values ('pedidos', p_pedido_id, 'CANCELAR_PANEL',
          jsonb_build_object('estado', v_ped.estado),
          jsonb_build_object('causa', v_causa, 'nota_interna', v_nota_int,
                             'destino', case when v_b.bp > 0 then p_destino end)
          || case when v_eleccion
                  then jsonb_build_object('constancia',
                         jsonb_build_object('medio', v_c->>'medio', 'fecha', v_fecha,
                                            'telefono_coincide', true, 'nota', v_nota))
                  else '{}'::jsonb end
          || case when v_parcial > 0
                  then jsonb_build_object('recibido_sin_registrar', v_parcial)
                  else '{}'::jsonb end);

  if v_b.bp > 0 then
    -- Total (§9.6): monto_de_pago = Bp; el saldo aplicado ya lo devolvió la caída.
    v_comp := public._crear_compensacion(
      p_pedido_id, 'cancelacion_con_pago',
      case when v_ped.metodo_pago = 'contra_entrega'
           then array['reembolso', 'credito', 'efectivo']
           else array['reembolso', 'credito'] end,
      v_b.bp, 0, null, null, 'esperando_eleccion', v_etiqueta);  -- 0048: etiqueta

    if p_destino = 'ofrecer_eleccion' then
      perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
        jsonb_build_object('compensacion_id', v_comp,
                           'causa_cancelacion', v_causa),  -- 0048: para la línea de T&C 9.4
        'comp_of:' || v_comp, now() + interval '7 days');

    elsif p_destino = 'credito' then
      update public.compensaciones
         set opcion_elegida = 'credito', monto_credito = v_b.bp,
             elegido_en = now(), elegido_por = 'tienda_whatsapp',
             constancia = jsonb_build_object('medio', v_c->>'medio', 'fecha', v_fecha,
                                             'telefono_coincide', true, 'nota', v_nota)
       where id = v_comp;
      perform public._emitir_credito(v_comp);
      -- Quien llama a _emitir_credito encola el aviso (regla del mapa §3.2, como _aplicar_eleccion de 3e).
      -- Invitada → credito_pendiente_cuenta: su aviso es compensacion_ofrecida (la reclama con cuenta + código).
      if (select estado from public.compensaciones where id = v_comp) = 'credito_emitido' then
        perform public._encolar_aviso(p_pedido_id, 'credito_emitido', 'clienta',
          jsonb_build_object('compensacion_id', v_comp,
                             'causa_cancelacion', v_causa),  -- 0048: para la línea de la bonificación
          'credito_emitido:' || v_comp || ':' || floor(extract(epoch from now()))::bigint,
          now() + interval '7 days');
      else
        perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
          jsonb_build_object('compensacion_id', v_comp,
                             'causa_cancelacion', v_causa),  -- 0048
          'comp_of:' || v_comp, now() + interval '7 days');
      end if;

    elsif p_destino = 'reembolso' then
      v_disp := now() + interval '24 hours';
      update public.compensaciones
         set estado = 'por_transferir', opcion_elegida = 'reembolso', monto_transferir = v_b.bp,
             medio_devolucion = v_medio,
             elegido_en = now(), elegido_por = 'tienda_whatsapp',
             constancia = jsonb_build_object('medio', v_c->>'medio', 'fecha', v_fecha,
                                             'telefono_coincide', true, 'nota', v_nota),
             disponible_desde = v_disp,
             transferir_antes_de = public._mas_dias_habiles(
               v_disp, public._plazo('reembolso_dias_habiles')::int, true)
       where id = v_comp;
      if v_medio = 'transferencia' then
        insert into public.compensacion_cuentas(compensacion_id, clabe, clabe_ultimos4, titular, banco)
        values (v_comp, v_clabe, right(v_clabe, 4), btrim(v_c->>'titular'), btrim(v_c->>'banco'));
      end if;
      perform public._encolar_aviso(p_pedido_id, 'reembolso_registrado', 'clienta',
        jsonb_build_object('compensacion_id', v_comp,
                           'causa_cancelacion', v_causa),  -- 0048: para la línea de la bonificación
        'reembolso_registrado:' || v_comp || ':' || floor(extract(epoch from now()))::bigint,
        now() + interval '7 days');

    else -- fuera_del_sitio: la dueña ya le devolvió por fuera.
      update public.compensaciones
         set estado = 'transferido', opcion_elegida = 'reembolso', monto_transferir = v_b.bp,
             elegido_en = now(), elegido_por = 'tienda_whatsapp',
             transferido_en = now(), transferido_por = auth.uid(),
             referencia = v_ref, nota = v_etiqueta || ' · ' || v_nota  -- 0048: etiqueta
       where id = v_comp;
    end if;
  end if;

  return jsonb_build_object('ok', true, 'compensacion_id', v_comp,
                            'destino', case when v_b.bp > 0 then p_destino end);
end;
$$;
revoke all on function public.cancelar_pedido_panel(uuid, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.cancelar_pedido_panel(uuid, text, text, jsonb, text) to authenticated;

-- <<< 0048 §3

-- >>> 0048 §4 · Devoluciones: descuento por daño, rechazo y existencia (C/H3, C/H8)

-- §4.1 · _recibir_devolucion (nueva, interna): el cuerpo COMPLETO de
--        marcar_devolucion_recibida (0036:7019-7181) movido aquí SIN el chequeo
--        de rol (lo hace cada envoltorio: §4.2 y §4.3). Cambios marcados
--        «-- 0048:» (C/H3; T&C 8.4 y 8.5):
--        - con p_descuento, ANTES de la primera escritura se valida todo: solo
--          revocación; de 1 a 4 fotos que existan en el bucket «devoluciones»
--          bajo la carpeta de ESTA devolución; motivo de 10 a 300; y el
--          descuento no pasa del tope (D1) sobre el valor pagado de las piezas;
--        - el descuento sale primero de la parte en saldo y luego del dinero (D5);
--          lo que de verdad se retuvo de cada parte queda en la devolución
--          (descuento_retenido_pago/_saldo) y _bolsa (§5.1) ya no lo devuelve;
--        - con descuento, una devolución ya recibida solo responde «ya
--          recibida» si tiene ESE descuento: no se aplica en silencio;
--        - sin reingresar (D6), la bitácora deja el +c de siempre (una
--          cancelación posterior lo netea) y un −c de merma, sin tocar
--          inventario: neto 0 y «Avísame» no despierta;
--        - el aviso devolucion_recibida lleva el descuento, el motivo y las
--          fotos (el correo las adjunta, D4);
--        - T6: el aviso dice lo que DE VERDAD se retuvo (con la bolsa corta es
--          menos que lo pedido; sin nada retenido no habla de descuento), y
--          «ya recibida» también responde monto_compensacion;
--        - T6: el % del tope se lee como en el panel (leerTopeDescuento): el
--          número de la clave (JSON número, sin ceros de más, o texto) de 1 a 3
--          enteros y hasta 4 decimales, acotado a 1–50; si no, el 20 %.
--        - B7 T4 (revisión): la parcial quita los puntos de las piezas devueltas.
create or replace function public._recibir_devolucion(
  p_devolucion_id uuid, p_nota text, p_punto_entrega text,
  p_descuento numeric, p_motivo text, p_fotos text[], p_reingresar boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pid    uuid;
  v        public.pedidos;
  d        public.devoluciones;
  v_items  uuid[];
  v_full   boolean;
  v_espera boolean;
  v_valor  numeric;
  v_dp     numeric;
  v_ds     numeric;
  v_extra  numeric := 0;
  v_comp   uuid;
  b        record;
  r        record;
  -- 0048: descuento por daño (C/H3).
  v_desc      numeric := round(p_descuento, 2);
  v_motivo    text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_reingresa boolean := coalesce(p_reingresar, true);
  v_tope      numeric;
  v_pct       text;
  v_ds2       numeric;
  v_dp0       numeric;
  v_ds0       numeric;
  v_admin     uuid;
  v_retenido  numeric;  -- 0048 (T6)
  v_neto      int;      -- 0048 (B7 T4, revisión)
  v_debe      int;      -- 0048 (B7 T4, revisión)
begin
  -- 0048: sin chequeo de rol; lo hacen marcar_devolucion_recibida y recibir_devolucion_con_descuento.
  if p_punto_entrega is not null and p_punto_entrega not in (
       'Walmart Las Palmas Diamante (Colosio)', 'Zócalo de Acapulco', 'Galerías Acapulco', 'Galerías Diana') then
    return jsonb_build_object('ok', false, 'error', 'PUNTO_INVALIDO');
  end if;
  select pedido_id into v_pid from public.devoluciones where id = p_devolucion_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'DEVOLUCION_NO_RECIBIBLE');
  end if;

  v := public._bloquear_pedido(v_pid);
  select * into d from public.devoluciones where id = p_devolucion_id for update;
  -- 'recibida' también en revocación: una pieza con Bp + Bs = 0 no genera compensación.
  if d.estado in ('compensada', 'recibida') then
    -- 0048: con descuento, «ya recibida» solo si ya tiene ESE descuento (la misma llamada
    --       repetida). Recibida sin él (o con otro), el descuento no se aplica en silencio.
    if v_desc is not null and d.descuento_dano is distinct from v_desc then
      return jsonb_build_object('ok', false, 'error', 'DEVOLUCION_NO_RECIBIBLE');
    end if;
    return jsonb_build_object('ok', true, 'ya_recibida', true, 'estado', d.estado,
                              'compensacion_id', d.compensacion_id,
                              -- 0048 (T6): lo que el panel anuncia también al repetir (dos pestañas, reenvío).
                              'monto_compensacion', coalesce((select k.monto_de_pago + k.monto_de_saldo
                                                                from public.compensaciones k
                                                               where k.id = d.compensacion_id), 0));
  end if;
  -- H5 (n.º 3, T21): la reversa de la pena regresa el pedido a esperar la preventa
  -- (preventa_anticipo y, con el comprobante a tiempo, por_validar; después pagado o
  -- en_preparacion) con lo de existencia ya enviado. Una devolución abierta de esas piezas
  -- se recibe igual (A.3 sin excepción); la preventa, que no ha salido, queda fuera.
  v_espera := v.existencia_enviada_en is not null
              and v.estado in ('preventa_anticipo', 'por_validar', 'pagado', 'en_preparacion');
  if d.estado <> 'solicitada'
     or (d.tipo = 'revocacion'
         and not (v.estado in ('enviado', 'en_reparto', 'entregado') or v_espera)) then
    return jsonb_build_object('ok', false, 'error', 'DEVOLUCION_NO_RECIBIBLE');
  end if;

  -- 0048: los renglones (antes se calculaban después del update) y su valor pagado (antes solo
  --       en la parcial; COH-06: sin envío, con el descuento del pedido prorrateado) se miden
  --       ANTES de la primera escritura: el tope del descuento se mide sobre ellos.
  select coalesce(array_agg(i.id order by i.id), '{}') into v_items
    from public.pedido_items i
   where i.pedido_id = v.id and i.cancelado_en is null
     and (d.pedido_item_ids is null or i.id = any (d.pedido_item_ids))
     and (not v_espera or not i.es_preventa);
  select round(sum(i.precio_unitario * i.cantidad)
               * coalesce(1 - coalesce(v.descuento, 0) / nullif(v.subtotal, 0), 1), 2)
    into v_valor
    from public.pedido_items i
   where i.id = any (v_items);

  -- 0048: con descuento, todo se valida aquí (todo o nada; T&C 8.4 «solo podemos descontar el
  --       daño que podamos demostrar» y 8.5 «te mandamos fotos»).
  if v_desc is not null then
    if d.tipo <> 'revocacion' then
      raise exception 'DEVOLUCION_NO_RECIBIBLE';
    end if;
    if v_desc <= 0 then
      raise exception 'DESCUENTO_INVALIDO';
    end if;
    if p_fotos is null or cardinality(p_fotos) not between 1 and 4
       or (select count(distinct f) from unnest(p_fotos) f) <> cardinality(p_fotos)
       or exists (select 1 from unnest(p_fotos) f
                   where f is null
                      or f !~ ('^' || d.id::text || '/[0-9a-f-]{36}[.](png|jpg|jpeg|webp)$')
                      or not exists (select 1 from storage.objects o
                                      where o.bucket_id = 'devoluciones' and o.name = f)) then
      raise exception 'FOTOS_REQUERIDAS';
    end if;
    if v_motivo is null or char_length(v_motivo) not between 10 and 300 then
      raise exception 'MOTIVO_DANO_INVALIDO';
    end if;
    -- D1: de 1 a 50 % (20 por omisión, también si la clave no trae un número: sin error
    --     crudo). Sin piezas que recibir el tope es 0.
    -- 0048 (T6): igual que leerTopeDescuento (src/lib/config/fase3.ts): un JSON número se lee
    --       sin ceros de más (30.00000 es 30, como en JavaScript); un texto, tal cual.
    v_pct := case jsonb_typeof(public._config('devoluciones') -> 'descuento_dano_tope_pct')
               when 'number' then trim_scale((public._config('devoluciones') -> 'descuento_dano_tope_pct')::numeric)::text
               when 'string' then public._config('devoluciones') ->> 'descuento_dano_tope_pct'
             end;
    v_tope := round(coalesce(v_valor, 0)
                    * case when v_pct ~ '^[0-9]{1,3}([.][0-9]{1,4})?$'
                           then least(greatest(v_pct::numeric, 1), 50)
                           else 20 end
                    / 100, 2);
    if v_desc > v_tope then
      raise exception 'DESCUENTO_EXCEDE_TOPE';
    end if;
  end if;

  -- COH-09: si no avisó de la guía, cuenta el día en que la entregó.
  update public.devoluciones
     set estado = 'recibida',
         recibida_en = now(),
         enviado_en = coalesce(enviado_en, now()),
         medio_regreso = case when p_punto_entrega is not null then 'en_persona'
                              else coalesce(medio_regreso, 'paqueteria') end,
         punto_entrega = coalesce(p_punto_entrega, punto_entrega),
         nota = concat_ws(' · ', nota, nullif(btrim(coalesce(p_nota, '')), ''))
   where id = d.id;

  if d.tipo <> 'revocacion' then
    return jsonb_build_object('ok', true, 'estado', 'recibida', 'compensacion_id', null, 'total', false);
  end if;

  -- 0048: v_items ya se calculó antes del update.
  -- Nada que reingresar (los renglones ya se habían cancelado): queda recibida, sin T20.
  if cardinality(v_items) = 0 then
    return jsonb_build_object('ok', true, 'estado', 'recibida', 'compensacion_id', null, 'total', false);
  end if;
  v_full := not v_espera
            and not exists (select 1 from public.pedido_items i
                             where i.pedido_id = v.id and i.cancelado_en is null
                               and not (i.id = any (v_items)));

  -- Reingreso de lo que volvió, en el libro del pedido con la nota de las cancelaciones:
  -- así una cancelación posterior (T21: la reversa de la pena deja el pedido vivo) netea
  -- esta pieza y no la repone dos veces (mismo criterio que el ajuste de §D al vencer).
  -- 0048: quién lo registró, una vez (sirve al +c y a la merma).
  v_admin := (select ua.id from public.usuarios_admin ua where ua.auth_user_id = auth.uid() limit 1);
  for r in select variante_id, sum(cantidad)::int as c
             from public.pedido_items
            where id = any (v_items) and variante_id is not null
            group by variante_id
            order by variante_id
  loop
    -- 0048 (D6): la pieza dañada no vuelve a la venta salvo «Se puede volver a vender».
    if v_reingresa then
      perform 1 from public.inventario where variante_id = r.variante_id for update;
      update public.inventario
         set stock_actual = stock_actual + r.c, actualizado_en = now()
       where variante_id = r.variante_id;
    end if;
    insert into public.movimientos_inventario (variante_id, delta, motivo, pedido_id, usuario_admin_id, nota)
    values (r.variante_id, r.c, 'ajuste', v.id, v_admin, 'reposicion_cancelacion');
    -- 0048 (D6): sin reingreso, la merma deja el neto en 0 sin tocar inventario.
    if not v_reingresa then
      insert into public.movimientos_inventario (variante_id, delta, motivo, pedido_id, usuario_admin_id, nota)
      values (r.variante_id, -r.c, 'merma', v.id, v_admin, 'devolucion_con_dano');
    end if;
  end loop;

  if v_full then
    -- Cancelación total (3b, mapa §3.2): sin lo que retuvo L2; se mide antes de cancelar.
    select * into b from public._bolsa_caida(v.id);
    -- L1 del maestro: el 100 % de lo pagado, envío de ida incluido (salvo la bandera del abogado).
    v_dp := greatest(b.bp, 0);
    -- A.1.1 (L1): el envío extra que sí se prestó no se devuelve (mismo criterio que _cancelacion_clienta).
    if v.existencia_enviada_en is not null then
      select coalesce(sum(coalesce(g.monto_recibido, g.monto)), 0) into v_extra
        from public.pagos g
       where g.pedido_id = v.id and g.concepto = 'envio_extra' and g.estado = 'aprobado';
      v_dp := greatest(v_dp - v_extra, 0);
    end if;
    if coalesce((public._config('banderas_legales') ->> 'revocacion_descuenta_envio')::boolean, false) then
      -- Solo el envío que sigue dentro de Bp: el original ya compensado (envio_no_prestado) no se descuenta dos veces.
      v_dp := greatest(v_dp - greatest(v.envio_costo - coalesce(
                (select sum(k.monto_de_pago) from public.compensaciones k
                  where k.pedido_id = v.id and k.causa = 'envio_no_prestado' and k.pago_id is null
                    and k.estado not in ('cancelada', 'sin_efecto', 'propuesta')), 0), 0), 0);
    end if;
    v_ds := greatest(b.bs, 0);
    perform set_config('saskesita.aviso_especifico', 'on', true);
    -- T20. También desde enviado/en_reparto: la pieza volvió aunque nadie marcó la entrega.
    update public.pedidos
       set estado = 'cancelado',
           cancelado_origen = 'clienta',
           cancelado_en = now(),
           cancelado_por = auth.uid(),
           credito_devuelto = true,
           motivo_cancelacion = 'Devolución recibida: la clienta canceló su compra'
     where id = v.id;
  else
    -- COH-06: parcial = solo esas piezas, sin envío, con el descuento del pedido prorrateado.
    -- 0048: v_valor ya se calculó antes del update, con la misma fórmula.
    select * into b from public._bolsa(v.id);
    v_dp := least(v_valor, greatest(b.bp, 0));
    v_ds := least(v_valor - v_dp, greatest(b.bs, 0));
    update public.pedido_items
       set cancelado_en = now(), cancelacion_causa = 'revocacion'
     where id = any (v_items);
    -- 0048 (B7 T4, revisión): los renglones cancelados no suman puntos (0036 E7b). El pedido sigue
    --       entregado, así que puntos_segun_estado_pedido no corre y la clienta conservaba los
    --       puntos de lo que devolvió (1 punto = $1 de saldo). Se quitan aquí los que sobran sobre
    --       lo que sigue vivo, como _cancelar_renglones_preventa (0049 T14, revisión): movimiento
    --       negativo y cuenta_puntos (si ya los canjeó, queda en deuda, como al cancelar; 0031).
    --       Sin puntos de más (antes del saldo) no hace nada: el trigger los ajusta al liquidar o al
    --       cancelar.
    -- 0048 (B7-bis T1, 1): lo que le toca se mide con la misma condición que puntos_segun_estado_pedido
    --       (0036 E7b). Liquidado (pagado…entregado y sin pago pendiente con monto), lo vivo. Si no (el
    --       mixto que volvió a esperar su preventa tras la reversa de la pena, v_espera, con los puntos
    --       de lo de existencia que ganó al vencer), solo lo vivo y pagado completo (anticipo = precio):
    --       la preventa sin liquidar no gana puntos. Antes contaba la preventa viva y la clienta que
    --       devolvía lo de existencia se quedaba con los puntos de una preventa que no había pagado.
    if v.cliente_id is not null then
      select coalesce(sum(mp.delta), 0)::int into v_neto
        from public.movimientos_puntos mp
       where mp.pedido_id = v.id;
      if v.estado in ('pagado', 'en_preparacion', 'enviado', 'en_reparto', 'entregado')
         and not exists (select 1 from public.pagos pg
                          where pg.pedido_id = v.id and pg.estado = 'pendiente'
                            and pg.monto > 0 and pg.cerrado_en is null) then
        select floor(greatest(v.subtotal - coalesce(sum(i.precio_unitario * i.cantidad), 0), 0) / 100)::int
          into v_debe
          from public.pedido_items i
         where i.pedido_id = v.id and i.cancelado_en is not null;
      else
        select floor(coalesce(sum(i.precio_unitario * i.cantidad), 0) / 100)::int  -- 0048 (B7-bis T1, 1)
          into v_debe
          from public.pedido_items i
         where i.pedido_id = v.id and i.cancelado_en is null
           and i.anticipo_monto >= i.precio_unitario * i.cantidad;
      end if;
      if v_neto > v_debe then
        update public.cuenta_puntos
           set puntos = puntos - (v_neto - v_debe), actualizado_en = now()
         where cliente_id = v.cliente_id;
        insert into public.movimientos_puntos(cliente_id, delta, motivo, pedido_id)
          values (v.cliente_id, v_debe - v_neto, 'Devolución ' || v.numero, v.id);
      end if;
    end if;
  end if;

  -- 0048 (D5): el descuento sale primero de la parte en saldo y, si no alcanza, del dinero.
  --       Se guarda con su motivo, sus fotos (los tres o ninguno) y lo que DE VERDAD retuvo
  --       de cada parte: _bolsa (§5.1) lo cuenta en Kp/Ks y ya no lo devuelve después.
  if v_desc is not null then
    v_dp0 := v_dp;
    v_ds0 := v_ds;
    v_ds2 := greatest(v_ds - v_desc, 0);
    v_dp  := greatest(v_dp - (v_desc - (v_ds - v_ds2)), 0);
    v_ds  := v_ds2;
    update public.devoluciones
       set descuento_dano = v_desc,
           descuento_motivo = v_motivo,
           fotos_dano = p_fotos,
           descuento_retenido_pago = v_dp0 - v_dp,
           descuento_retenido_saldo = v_ds0 - v_ds
     where id = d.id;
  end if;

  if v_dp + v_ds > 0 then
    v_comp := public._crear_compensacion(v.id, 'revocacion', public._opciones_devolucion(v.id), v_dp, v_ds,
                                         null, case when v_full then null else v_items end);
    update public.compensaciones set devolucion_id = d.id where id = v_comp;
    update public.devoluciones set estado = 'compensada', compensacion_id = v_comp where id = d.id;
  end if;

  -- 0048 (T6): lo que DE VERDAD se retuvo (con la bolsa corta es menos que lo pedido). Sin nada
  --       retenido el correo no habla de descuento.
  v_retenido := nullif(coalesce(v_dp0 - v_dp, 0) + coalesce(v_ds0 - v_ds, 0), 0);
  perform public._encolar_aviso(v.id, 'devolucion_recibida', 'clienta',
    jsonb_strip_nulls(jsonb_build_object('devolucion_id', d.id, 'compensacion_id', v_comp,
      -- 0048: cuánto se descontó, por qué y las fotos que adjunta el correo (D4).
      'descuento_dano', v_retenido,
      'motivo_dano', case when v_retenido is not null then v_motivo end,
      'fotos', case when v_retenido is not null then to_jsonb(p_fotos) end)),
    'devolucion_recibida:' || d.id, now() + interval '7 days');

  return jsonb_build_object('ok', true, 'estado', case when v_comp is null then 'recibida' else 'compensada' end,
                            'compensacion_id', v_comp, 'total', v_full,
                            -- 0048 (T5): lo que queda por devolver, para que el panel lo anuncie.
                            'monto_compensacion', case when v_comp is null then 0 else v_dp + v_ds end);
end;
$$;
-- 0048: interna; solo la llaman los envoltorios (como postgres).
revoke all on function public._recibir_devolucion(uuid, text, text, numeric, text, text[], boolean)
  from public, anon, authenticated, service_role;

-- §4.2 · marcar_devolucion_recibida (0036:7019): ahora es un envoltorio. Mismo
--        rol ({administradora,auxiliar}), misma firma y mismos permisos
--        (0036:7180-7181); recibe sin descuento y reingresa como siempre.
create or replace function public.marcar_devolucion_recibida(
  p_devolucion_id uuid, p_nota text, p_punto_entrega text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- 0048: el cuerpo vive en _recibir_devolucion (§4.1).
  return public._recibir_devolucion(p_devolucion_id, p_nota, p_punto_entrega, null, null, null, true);
end;
$$;
revoke all on function public.marcar_devolucion_recibida(uuid, text, text) from public, anon, authenticated;
grant execute on function public.marcar_devolucion_recibida(uuid, text, text) to authenticated;

-- §4.3 · recibir_devolucion_con_descuento (nueva, C/H3): el descuento es
--        dinero, así que solo la administradora. Por omisión la pieza dañada no
--        vuelve al inventario (D6). Delega en _recibir_devolucion (§4.1).
create or replace function public.recibir_devolucion_con_descuento(
  p_devolucion_id uuid, p_descuento numeric, p_motivo text, p_fotos text[], p_nota text,
  p_punto_entrega text default null, p_reingresar boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- Código propio (no DELTA_INVALIDO, que habla del signo de un ajuste de inventario).
  if p_descuento is null or round(p_descuento, 2) <= 0 then
    raise exception 'DESCUENTO_INVALIDO';
  end if;
  return public._recibir_devolucion(p_devolucion_id, p_nota, p_punto_entrega,
                                    p_descuento, p_motivo, p_fotos, coalesce(p_reingresar, false));
end;
$$;
revoke all on function public.recibir_devolucion_con_descuento(uuid, numeric, text, text[], text, text, boolean)
  from public, anon, authenticated;
grant execute on function public.recibir_devolucion_con_descuento(uuid, numeric, text, text[], text, text, boolean)
  to authenticated;

-- §4.4 · rechazar_devolucion: copia COMPLETA de la 0036 (0036:7183-7222), con
--        los cambios marcados «-- 0048:» (T6; C/H3; T&C 8.4 y 8.5; D2, D3).
--        Antes no avisaba a nadie y «Mi pedido» prometía «te escribimos con el
--        motivo».
--        - Revocación: solo «incompleta» o «sin_empaque» (8.4: sin usar y con
--          todo lo que traían). «pieza_usada» ya no: el daño demostrable va por
--          descuento con fotos (§4.1, D2).
--        - Reclamación (defecto, faltante, distinto, paquete perdido): solo
--          «no_procede», con la explicación que lee la clienta (10 a 300).
--        - Una revocación ya recibida no se rechaza: recibirla es aceptarla
--          (8.5: «Al recibirlas, las revisamos y te devolvemos lo que pagaste»;
--          ya reingresó, canceló piezas, compensó o retuvo un daño). Así lo
--          retenido por un daño sin compensación (bolsa corta) no vuelve a la
--          bolsa: la devolución se queda «recibida».
--        - Encola el correo devolucion_rechazada con el motivo (una vez por
--          devolución). Regresar las piezas lo paga la tienda (D3).
--        Mismo rol ({administradora}), misma firma y mismos permisos
--        (0036:7221-7222).
create or replace function public.rechazar_devolucion(p_devolucion_id uuid, p_motivo text, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pid  uuid;
  d      public.devoluciones;
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');  -- 0048
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- 0048: sin «pieza_usada» (D2); con «no_procede» para las reclamaciones.
  if p_motivo is null or p_motivo not in ('incompleta', 'sin_empaque', 'no_procede') then
    return jsonb_build_object('ok', false, 'error', 'MOTIVO_INVALIDO');
  end if;
  select pedido_id into v_pid from public.devoluciones where id = p_devolucion_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'DEVOLUCION_NO_RECIBIBLE');
  end if;
  perform public._bloquear_pedido(v_pid);
  select * into d from public.devoluciones where id = p_devolucion_id for update;
  if d.estado = 'rechazada' then
    return jsonb_build_object('ok', true, 'ya_rechazada', true);
  end if;
  -- 0048: el motivo va con el tipo: revocación, incompleta o sin empaque; reclamación, no procede.
  if (d.tipo = 'revocacion') <> (p_motivo in ('incompleta', 'sin_empaque')) then
    return jsonb_build_object('ok', false, 'error', 'MOTIVO_INVALIDO');
  end if;
  -- 0048: la explicación de «no procede» la lee la clienta en el correo.
  if p_motivo = 'no_procede' and (v_nota is null or char_length(v_nota) not between 10 and 300) then
    return jsonb_build_object('ok', false, 'error', 'EXPLICACION_INVALIDA');
  end if;
  -- 0048: una revocación solo se rechaza mientras está solicitada (recibirla es aceptarla, 8.5).
  if d.estado not in ('solicitada', 'recibida')
     or (d.tipo = 'revocacion' and d.estado <> 'solicitada') then
    return jsonb_build_object('ok', false, 'error', 'DEVOLUCION_NO_RECIBIBLE');
  end if;

  update public.devoluciones
     set estado = 'rechazada',
         motivo_rechazo = p_motivo,
         nota = concat_ws(' · ', nota, v_nota)
   where id = d.id;
  -- 0048 (C/H3): el correo con el motivo; la explicación solo en «no procede».
  perform public._encolar_aviso(v_pid, 'devolucion_rechazada', 'clienta',
    jsonb_strip_nulls(jsonb_build_object('devolucion_id', d.id, 'motivo', p_motivo,
      'explicacion', case when p_motivo = 'no_procede' then v_nota end)),
    'devolucion_rechazada:' || d.id, now() + interval '7 days');
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.rechazar_devolucion(uuid, text, text) from public, anon, authenticated;
grant execute on function public.rechazar_devolucion(uuid, text, text) to authenticated;

-- §4.5 · solicitar_devolucion: copia COMPLETA de la 0036 (0036:6788-6859), con
--        los cambios marcados «-- 0048:» (T10, C/H8; T&C 8.1 y 8.2; D12). Un
--        pedido mixto atrasado con lo de existencia ya enviado se queda
--        esperando la preventa (preventa_anticipo, y con la reversa de la pena
--        por_validar, pagado o en_preparacion: el criterio de
--        _recibir_devolucion, §4.1). Antes ahí «Quiero devolverlo» daba
--        PEDIDO_CERRADO:
--        - se puede devolver lo de existencia, solo eso (sin piezas elegidas
--          son las de existencia vivas; la preventa se cancela, no se devuelve:
--          OPCION_NO_DISPONIBLE);
--        - los 5 días hábiles corren desde existencia_entregada_en, abiertos
--          mientras no haya fecha (como entregado_en, COH-08);
--        - un mixto que espera la preventa sin lo de existencia enviado
--          responde EXISTENCIA_NO_ENVIADA (todavía no hay qué devolver).
--        Cuando sale la preventa (enviado), todo el pedido sigue entregado_en.
--        Mismos permisos (0036:6858-6859).
create or replace function public.solicitar_devolucion(
  p_numero text, p_token text, p_auth_uid uuid, p_codigo text, p_item_ids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acc     record;
  v         public.pedidos;
  v_dev     uuid;
  v_avisado timestamptz;
  v_espera  boolean;  -- 0048 (T10)
  v_exist   uuid[];   -- 0048 (T10)
begin
  perform public._solo_servidor();
  p_item_ids := nullif(p_item_ids, '{}');
  select * into v_acc from public._acceso_pedido(p_numero, p_token, p_auth_uid);
  if not found then
    return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
  end if;

  v := public._bloquear_pedido(v_acc.pedido_id);
  -- 0048 (T10): lo de existencia ya salió y el pedido sigue esperando la preventa.
  v_espera := v.existencia_enviada_en is not null
              and v.estado in ('preventa_anticipo', 'por_validar', 'pagado', 'en_preparacion');
  if v.estado not in ('enviado', 'en_reparto', 'entregado') and not v_espera then
    -- 0048 (T10): un mixto que espera la preventa: lo de existencia todavía no sale.
    if v.estado in ('preventa_anticipo', 'por_validar', 'pagado', 'en_preparacion')
       and exists (select 1 from public.pedido_items i
                    where i.pedido_id = v.id and i.cancelado_en is null and i.es_preventa)
       and exists (select 1 from public.pedido_items i
                    where i.pedido_id = v.id and i.cancelado_en is null and not i.es_preventa) then
      return jsonb_build_object('ok', false, 'error', 'EXISTENCIA_NO_ENVIADA');
    end if;
    return jsonb_build_object('ok', false, 'error', 'PEDIDO_CERRADO');
  end if;

  select id into v_dev
    from public.devoluciones
   where pedido_id = v.id and tipo = 'revocacion' and estado in ('solicitada', 'recibida')
   order by solicitada_en desc
   limit 1;
  if found then
    return jsonb_build_object('ok', true, 'ya_solicitada', true, 'devolucion_id', v_dev);
  end if;

  if p_item_ids is not null and exists (
       select 1 from unnest(p_item_ids) as x(id)
        where not exists (select 1 from public.pedido_items i
                           where i.id = x.id and i.pedido_id = v.id and i.cancelado_en is null)) then
    return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
  end if;

  -- 0048 (T10): esperando la preventa, solo lo de existencia; sin piezas elegidas, todo eso.
  if v_espera then
    select coalesce(array_agg(i.id order by i.id), '{}') into v_exist
      from public.pedido_items i
     where i.pedido_id = v.id and i.cancelado_en is null and not i.es_preventa;
    if cardinality(v_exist) = 0 or (p_item_ids is not null and not (p_item_ids <@ v_exist)) then
      return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
    end if;
    p_item_ids := coalesce(p_item_ids, v_exist);
  end if;

  if v_acc.por_sesion and p_codigo is null then
    v_avisado := now();
  else
    v_avisado := public._canjear_codigo_pedido(v.id, 'cancelar_compra', p_codigo, null);
    if v_avisado is null then
      return jsonb_build_object('ok', false, 'error', 'CODIGO_INVALIDO');
    end if;
  end if;

  -- Sin entregado_en la ventana sigue abierta (COH-08).
  -- 0048 (T10): esperando la preventa, desde que recibió lo de existencia (D12).
  if (not v_espera and v.entregado_en is not null and v_avisado > public._devolver_hasta(v.entregado_en))
     or (v_espera and v.existencia_entregada_en is not null
         and v_avisado > public._devolver_hasta(v.existencia_entregada_en)) then
    return jsonb_build_object('ok', false, 'error', 'FUERA_DE_PLAZO');
  end if;

  v_dev := gen_random_uuid();
  insert into public.devoluciones (id, pedido_id, tipo, pedido_item_ids, solicitada_en, avisado_en, origen_aviso)
  values (v_dev, v.id, 'revocacion', p_item_ids, now(), v_avisado, 'mi_pedido');

  perform public._encolar_aviso(v.id, 'devolucion_solicitada', 'clienta',
    jsonb_build_object('devolucion_id', v_dev), 'devolucion_solicitada:' || v_dev, now() + interval '7 days');
  -- Clave por devolución: con 'cancel:<pedido>' a secas callaban la 2.ª devolución y la cancelación total.
  perform public._encolar_aviso(v.id, 'tienda_cancelacion_clienta', 'tienda',
    jsonb_build_object('devolucion_id', v_dev), 'cancel:' || v.id || ':' || v_dev, now() + interval '24 hours');

  return jsonb_build_object('ok', true, 'devolucion_id', v_dev,
    'enviar_antes_de', public._mas_dias_habiles(v_avisado,
                         coalesce(public._plazo('devolucion_envio_dias_habiles'), 10)::int));
end;
$$;
revoke all on function public.solicitar_devolucion(text, text, uuid, text, uuid[]) from public, anon, authenticated;
grant execute on function public.solicitar_devolucion(text, text, uuid, text, uuid[]) to service_role;

-- §4.6 · registrar_devolucion_panel: copia COMPLETA de la 0036 (0036:6904-6975),
--        con los cambios marcados «-- 0048:» (T10, C/H8). Lo que llegó por
--        correo o WhatsApp sigue las mismas reglas de §4.5 en un mixto que
--        espera la preventa: solo piezas de existencia (también en una
--        reclamación: la preventa no ha salido), la ventana de la revocación
--        desde existencia_entregada_en y EXISTENCIA_NO_ENVIADA si todavía no
--        sale. Mismo rol y mismos permisos (0036:6973-6976).
--        Revisión de B7-ter T1 (D-a): FECHA_ANTERIOR_AL_PEDIDO si la hora del mensaje es de antes de
--        la compra.
--        B7-ter T1 (D-b): devuelve {devolucion_id, ya_existia} (era el uuid a secas) para que el panel
--        diga que ya había una solicitud y no se creó otra, en vez de recargar como si hubiera salido
--        bien. Cambia el tipo que devuelve: «create or replace» no puede, así que se borra antes la de
--        uuid (solo si sigue siendo esa: la migración se puede volver a correr).
do $$
begin
  if (select p.prorettype from pg_proc p
       where p.oid = to_regprocedure('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)'))
     = 'uuid'::regtype then
    drop function public.registrar_devolucion_panel(uuid, text, text, timestamptz, uuid[], text);
  end if;
end;
$$;
create or replace function public.registrar_devolucion_panel(
  p_pedido_id uuid, p_tipo text, p_origen text, p_avisado_en timestamptz, p_item_ids uuid[], p_nota text)
returns jsonb  -- 0048 (B7-ter T1, D-b): era uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v        public.pedidos;
  v_dev    uuid;
  v_espera boolean;  -- 0048 (T10)
  v_exist  uuid[];   -- 0048 (T10)
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_tipo is null or p_tipo not in ('revocacion', 'defecto', 'faltante', 'distinto', 'paquete_perdido')
     or p_origen is null or p_origen not in ('correo', 'whatsapp') then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  if p_avisado_en is null or p_avisado_en > now() then
    raise exception 'AVISO_FUTURO';
  end if;
  p_item_ids := nullif(p_item_ids, '{}');

  v := public._bloquear_pedido(p_pedido_id);
  if v.id is null then
    raise exception 'PEDIDO_INEXISTENTE';
  end if;
  -- 0048 (revisión de B7-ter T1, D-a): la hora del mensaje decide FUERA_DE_PLAZO (abajo); una anterior
  -- al minuto de la compra es un error de captura. Sin otro límite más fino.
  if p_avisado_en < date_trunc('minute', v.creado_en) then
    raise exception 'FECHA_ANTERIOR_AL_PEDIDO';
  end if;
  -- 0048 (T10): el mismo criterio de §4.5.
  v_espera := v.existencia_enviada_en is not null
              and v.estado in ('preventa_anticipo', 'por_validar', 'pagado', 'en_preparacion');
  if v.estado not in ('enviado', 'en_reparto', 'entregado') and not v_espera then
    if v.estado in ('preventa_anticipo', 'por_validar', 'pagado', 'en_preparacion')
       and exists (select 1 from public.pedido_items i
                    where i.pedido_id = v.id and i.cancelado_en is null and i.es_preventa)
       and exists (select 1 from public.pedido_items i
                    where i.pedido_id = v.id and i.cancelado_en is null and not i.es_preventa) then
      raise exception 'EXISTENCIA_NO_ENVIADA';  -- 0048 (T10)
    end if;
    raise exception 'PEDIDO_CERRADO';
  end if;

  select id into v_dev
    from public.devoluciones
   where pedido_id = v.id and estado <> 'rechazada'
     and ((tipo = p_tipo and avisado_en = p_avisado_en)
          or (p_tipo = 'revocacion' and tipo = 'revocacion' and estado in ('solicitada', 'recibida')))
   order by solicitada_en desc
   limit 1;
  if found then
    return jsonb_build_object('devolucion_id', v_dev, 'ya_existia', true);  -- 0048 (B7-ter T1, D-b)
  end if;

  if p_item_ids is not null and exists (
       select 1 from unnest(p_item_ids) as x(id)
        where not exists (select 1 from public.pedido_items i
                           where i.id = x.id and i.pedido_id = v.id and i.cancelado_en is null)) then
    raise exception 'OPCION_NO_DISPONIBLE';
  end if;
  -- 0048 (T10): esperando la preventa, solo lo de existencia; sin piezas elegidas, todo eso.
  if v_espera then
    select coalesce(array_agg(i.id order by i.id), '{}') into v_exist
      from public.pedido_items i
     where i.pedido_id = v.id and i.cancelado_en is null and not i.es_preventa;
    if cardinality(v_exist) = 0 or (p_item_ids is not null and not (p_item_ids <@ v_exist)) then
      raise exception 'OPCION_NO_DISPONIBLE';
    end if;
    p_item_ids := coalesce(p_item_ids, v_exist);
  end if;
  -- 0048 (T10): esperando la preventa, la ventana corre desde existencia_entregada_en (D12).
  if p_tipo = 'revocacion'
     and ((not v_espera and v.entregado_en is not null
           and p_avisado_en > public._devolver_hasta(v.entregado_en))
          or (v_espera and v.existencia_entregada_en is not null
              and p_avisado_en > public._devolver_hasta(v.existencia_entregada_en))) then
    raise exception 'FUERA_DE_PLAZO';
  end if;

  v_dev := gen_random_uuid();
  insert into public.devoluciones (id, pedido_id, tipo, pedido_item_ids, solicitada_en, avisado_en,
                                   origen_aviso, responder_antes_de, nota, evidencias, creado_por)
  values (v_dev, v.id, p_tipo, p_item_ids, p_avisado_en, p_avisado_en, p_origen,
          case when p_tipo <> 'revocacion' then p_avisado_en + interval '15 days' end,
          case when p_tipo = 'revocacion' then nullif(btrim(coalesce(p_nota, '')), '') end,
          case when p_tipo <> 'revocacion' then nullif(btrim(coalesce(p_nota, '')), '') end,
          auth.uid());

  if p_tipo = 'revocacion' then
    perform public._encolar_aviso(v.id, 'devolucion_solicitada', 'clienta',
      jsonb_build_object('devolucion_id', v_dev), 'devolucion_solicitada:' || v_dev, now() + interval '7 days');
  end if;
  return jsonb_build_object('devolucion_id', v_dev, 'ya_existia', false);  -- 0048 (B7-ter T1, D-b)
end;
$$;
revoke all on function public.registrar_devolucion_panel(uuid, text, text, timestamptz, uuid[], text)
  from public, anon, authenticated;
grant execute on function public.registrar_devolucion_panel(uuid, text, text, timestamptz, uuid[], text)
  to authenticated;

-- §4.7 · confirmar_recibido: copia COMPLETA de la 0036 (0036:6862-6901), con
--        los cambios marcados «-- 0048:» (T10, C/H8; T&C 8.1; D12, D13). En un
--        mixto que espera la preventa con lo de existencia ya enviado, «Ya las
--        recibí» fija existencia_entregada_en (una vez; repetirlo no la mueve)
--        y abre los 5 días hábiles para devolver esas piezas, sin cambiar el
--        estado ni mandar correo (D13: «Mi pedido» muestra la fecha). Mismos
--        permisos (0036:6900-6901).
create or replace function public.confirmar_recibido(p_numero text, p_token text, p_auth_uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acc record;
  v     public.pedidos;
  v_ya  boolean;  -- 0048 (T10)
begin
  perform public._solo_servidor();
  select * into v_acc from public._acceso_pedido(p_numero, p_token, p_auth_uid);
  if not found then
    return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
  end if;

  v := public._bloquear_pedido(v_acc.pedido_id);
  if v.estado = 'entregado' then
    if v.entregado_en is null then
      update public.pedidos set entregado_en = now() where id = v.id returning * into v;
    end if;
    return jsonb_build_object('ok', true, 'ya_entregado', true, 'entregado_en', v.entregado_en,
                              'devolver_hasta', public._devolver_hasta(v.entregado_en));
  end if;
  -- 0048 (T10): lo de existencia de un mixto que sigue esperando la preventa.
  if v.existencia_enviada_en is not null
     and v.estado in ('preventa_anticipo', 'por_validar', 'pagado', 'en_preparacion') then
    v_ya := v.existencia_entregada_en is not null;
    if not v_ya then
      update public.pedidos set existencia_entregada_en = now() where id = v.id returning * into v;
      insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
      values ('pedidos', v.id, 'EXISTENCIA_ENTREGADA', null,
              jsonb_build_object('existencia_entregada_en', v.existencia_entregada_en, 'por', 'clienta'));
    end if;
    return jsonb_build_object('ok', true, 'ya_entregada', v_ya,
                              'existencia_entregada_en', v.existencia_entregada_en,
                              'devolver_hasta', public._devolver_hasta(v.existencia_entregada_en));
  end if;
  if v.estado not in ('enviado', 'en_reparto') then
    return jsonb_build_object('ok', false, 'error', 'PEDIDO_CERRADO');
  end if;
  if exists (select 1 from public.pagos
              where pedido_id = v.id and estado = 'pendiente' and monto > 0 and cerrado_en is null) then
    return jsonb_build_object('ok', false, 'error', 'ESTADO_NO_COBRABLE');
  end if;

  perform set_config('saskesita.aviso_especifico', 'on', true);
  update public.pedidos set estado = 'entregado' where id = v.id returning * into v;
  return jsonb_build_object('ok', true, 'entregado_en', v.entregado_en,
                            'devolver_hasta', public._devolver_hasta(v.entregado_en));
end;
$$;
revoke all on function public.confirmar_recibido(text, text, uuid) from public, anon, authenticated;
grant execute on function public.confirmar_recibido(text, text, uuid) to service_role;

-- §4.8 · marcar_existencia_entregada (nueva; T10, C/H8; D12): «Lo de existencia
--        ya se entregó» del panel, para cuando la clienta no tocó «Ya las
--        recibí». Administradora o auxiliar. Exige lo de existencia enviado
--        (EXISTENCIA_NO_ENVIADA) y el pedido esperando la preventa (después
--        manda entregado_en: PEDIDO_CERRADO). Idempotente: ya marcada responde
--        ya_entregada sin mover la fecha. Deja EXISTENCIA_ENTREGADA en la
--        bitácora; no manda correo (D13).
create or replace function public.marcar_existencia_entregada(p_pedido_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v    public.pedidos;
  v_ya boolean;
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;
  v := public._bloquear_pedido(p_pedido_id);
  if v.id is null then raise exception 'PEDIDO_INEXISTENTE'; end if;
  if v.existencia_enviada_en is null then raise exception 'EXISTENCIA_NO_ENVIADA'; end if;
  v_ya := v.existencia_entregada_en is not null;
  if not v_ya then
    if v.estado not in ('preventa_anticipo', 'por_validar', 'pagado', 'en_preparacion') then
      raise exception 'PEDIDO_CERRADO';
    end if;
    update public.pedidos set existencia_entregada_en = now() where id = v.id returning * into v;
    insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues, actor_auth_uid)
    values ('pedidos', v.id, 'EXISTENCIA_ENTREGADA', null,
            jsonb_build_object('existencia_entregada_en', v.existencia_entregada_en, 'por', 'panel'), auth.uid());
  end if;
  return jsonb_build_object('ok', true, 'ya_entregada', v_ya,
                            'existencia_entregada_en', v.existencia_entregada_en,
                            'devolver_hasta', public._devolver_hasta(v.existencia_entregada_en));
end;
$$;
revoke all on function public.marcar_existencia_entregada(uuid) from public, anon, authenticated;
grant execute on function public.marcar_existencia_entregada(uuid) to authenticated;

-- §4.9 · _mi_pedido_cancelacion (0036:8161-8224; la de 0036:4227 es solo el
--        esbozo): copia completa. Cambios marcados «-- 0048:» (T5, C/H3; T&C
--        8.5): el objeto `devolucion` lleva el descuento por daño (lo que de
--        verdad se retuvo, T6) y su motivo, que «Mi pedido» muestra con la línea
--        de Profeco; la Tarea 6 le agrega motivo_rechazo, y la Tarea 10 la
--        devolución de la existencia (C/H8; D12): `devolver_existencia` con
--        puede, devolver_hasta, entregada_en e item_ids cuando el pedido espera
--        la preventa con lo de existencia ya enviado y vivo, y
--        `devolucion.devolver_hasta` contado desde existencia_entregada_en en
--        ese caso. B4-bis T15: `reactivable` (_pedido_reactivable, §10.8), la misma
--        regla del correo para «Si todavía quieres tu pedido, no elijas».
--        B4-bis T18: `reposiciones` (§13), solo si hay reclamaciones repuestas.
--        Mismos permisos (0036:8225): interna, la llama mi_pedido.
create or replace function public._mi_pedido_cancelacion(p_pedido_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v       public.pedidos;
  d       public.devoluciones;
  v_hasta timestamptz;
  v_puede boolean := false;
  v_espera boolean;  -- 0048 (T10)
  v_exist  uuid[];   -- 0048 (T10)
begin
  select * into v from public.pedidos where id = p_pedido_id;
  select * into d
    from public.devoluciones
   where pedido_id = p_pedido_id and tipo = 'revocacion'
   order by solicitada_en desc
   limit 1;
  -- 0048 (T10): lo de existencia ya salió y el pedido sigue esperando la preventa (§4.5).
  v_espera := v.existencia_enviada_en is not null
              and v.estado in ('preventa_anticipo', 'por_validar', 'pagado', 'en_preparacion');
  if v_espera then
    select coalesce(array_agg(i.id order by i.id), '{}') into v_exist
      from public.pedido_items i
     where i.pedido_id = p_pedido_id and i.cancelado_en is null and not i.es_preventa;
  end if;

  if v.estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo', 'pagado', 'en_preparacion') then
    -- T&C 8.1: el mismo límite que _cancelacion_clienta (fin de la gracia del saldo de preventa).
    select max(pg.vence_en + make_interval(days => coalesce(public._plazo('gracia_liquidar_dias'), 3)::int))
      into v_hasta
      from public.pagos pg
     where pg.pedido_id = p_pedido_id and pg.concepto = 'saldo' and pg.estado = 'pendiente'
       and pg.cerrado_en is null and pg.vence_en is not null;
    v_puede := v_hasta is null or now() <= v_hasta;
    -- Decisión 7 + guarda de la parcial: con lo de existencia ya enviado, cancelar_por_clienta solo
    -- deja cancelar la preventa y solo en preventa_anticipo. Fuera de ahí (p. ej. por_validar con el
    -- comprobante del saldo en revisión) rechaza el total y la parcial: no se ofrece lo que falla.
    if v.existencia_enviada_en is not null and v.estado <> 'preventa_anticipo'
       and exists (select 1 from public.pedido_items i
                    where i.pedido_id = p_pedido_id and i.cancelado_en is null and not i.es_preventa) then
      v_puede := false;
    end if;
  elsif v.estado in ('enviado', 'en_reparto', 'entregado') then
    -- «Quiero devolverlo»: sin entregado_en la ventana sigue abierta (COH-08).
    v_hasta := public._devolver_hasta(v.entregado_en);
    v_puede := (v_hasta is null or now() <= v_hasta)
               and coalesce(d.estado not in ('solicitada', 'recibida'), true);
  end if;

  return jsonb_build_object(
    'puede_cancelar', v_puede,
    'solo_preventa', v_puede and v.estado = 'preventa_anticipo'
      and exists (select 1 from public.pedido_items i
                   where i.pedido_id = p_pedido_id and i.es_preventa and i.cancelado_en is null)
      and exists (select 1 from public.pedido_items i
                   where i.pedido_id = p_pedido_id and not i.es_preventa and i.cancelado_en is null),
    -- Decisión 7: con lo de existencia ya enviado, «Mi pedido» solo ofrece cancelar la preventa.
    'existencia_enviada', v.existencia_enviada_en is not null,
    'cancelar_hasta', v_hasta,
    -- 0048 (T15): si un comprobante tardío todavía reactiva el pedido (la guarda de aprobar_revision,
    --       _pedido_reactivable §10.8): solo así «Mi pedido» dice que elegir cierra la reactivación.
    'reactivable', public._pedido_reactivable(p_pedido_id, null),
    'devolucion', case when d.id is not null then jsonb_build_object(
      'id', d.id,
      'estado', d.estado,
      -- 0048 (T10): esperando la preventa, desde que recibió lo de existencia (D12).
      'devolver_hasta', public._devolver_hasta(case when v_espera then v.existencia_entregada_en
                                                    else v.entregado_en end),
      'enviar_antes_de', case when d.estado = 'solicitada' and d.enviado_en is null
                              then public._mas_dias_habiles(d.avisado_en,
                                     coalesce(public._plazo('devolucion_envio_dias_habiles'), 10)::int)
                         end,
      -- 0048 (T5, C/H3): el descuento por daño y su motivo (los dos o ninguno).
      -- 0048 (T6): lo que DE VERDAD se retuvo (con la bolsa corta, menos que lo pedido); sin
      --       nada retenido, sin descuento.
      'descuento_dano', nullif(coalesce(d.descuento_retenido_pago, 0) + coalesce(d.descuento_retenido_saldo, 0), 0),
      'descuento_motivo', case when coalesce(d.descuento_retenido_pago, 0) + coalesce(d.descuento_retenido_saldo, 0) > 0
                               then d.descuento_motivo end,
      -- 0048 (T6, C/H3): por qué no se aceptó; «Mi pedido» lo muestra.
      'motivo_rechazo', d.motivo_rechazo)
    end,
    -- 0048 (T10, C/H8; T&C 8.1, D12): «Tus piezas de existencia» de un mixto que espera la
    --       preventa. puede = dentro de los 5 días hábiles desde que las recibió (abierta sin
    --       fecha) y sin otra revocación abierta; item_ids son las que «Quiero devolverlas» manda.
    'devolver_existencia', case when v_espera and cardinality(v_exist) > 0 then jsonb_build_object(
      'puede', (v.existencia_entregada_en is null
                or now() <= public._devolver_hasta(v.existencia_entregada_en))
               and coalesce(d.estado not in ('solicitada', 'recibida'), true),
      'devolver_hasta', public._devolver_hasta(v.existencia_entregada_en),
      'entregada_en', v.existencia_entregada_en,
      'item_ids', to_jsonb(v_exist))
    end)
    -- 0048 (T18; T&C 7.3): «Te enviamos otra pieza» por cada reclamación repuesta (§13), con sus
    --       piezas y la guía si ya la hay. Sin reposiciones, la llave no va.
    || coalesce((select jsonb_build_object('reposiciones', jsonb_agg(jsonb_build_object(
           'id', dr.id,
           'tipo', dr.tipo,
           'repuesta_en', dr.repuesta_en,
           'guia', dr.reposicion_guia,
           'paqueteria', dr.reposicion_paqueteria,
           'piezas', (select coalesce(jsonb_agg(jsonb_build_object(
                               'producto_nombre', i.producto_nombre, 'variante_desc', i.variante_desc,
                               'cantidad', (x->>'cantidad')::int) order by i.producto_nombre, i.id), '[]'::jsonb)
                        from jsonb_array_elements(dr.reposicion_piezas) x
                        join public.pedido_items i on i.id = (x->>'item_id')::uuid))
           order by dr.repuesta_en, dr.id))
         from public.devoluciones dr
        where dr.pedido_id = p_pedido_id and dr.estado = 'repuesta'
       having count(*) > 0), '{}'::jsonb);
end;
$$;
revoke all on function public._mi_pedido_cancelacion(uuid) from public, anon, authenticated, service_role;

-- <<< 0048 §4

-- >>> 0048 §10 · Lo recibido en un pago incompleto se devuelve al cancelar (T14; T&C 8.3, 4.7, 9.2)
-- Va antes de §5 porque _bolsa (language sql) llama a _recibido_sin_registrar y su
-- cuerpo se valida al crearse. Sin redefinirse lo heredan, por _bolsa: _bolsa_caida,
-- _caida_total, _cancelar_pedido_interno y _cancelacion_clienta (la clienta cancela),
-- cancelar_pedido_panel (§3) y el tope (§5.2).

-- §10.0 · comprobantes.recibido (nueva): lo que llegó en una ronda rechazada por «monto
--         incompleto», fijado AL RECHAZARLA: monto del pago en ese momento − faltante (lo que
--         la administradora verificó, «Recibimos $X»). Lo llena un trigger, así rechazar_revision
--         (0047) no se redefine. Después ya no se recalcula: si el monto del pago baja (una
--         revocación parcial, _cancelar_renglones_preventa; abonar un excedente, _aplicar_eleccion;
--         _paso_lista), lo que ya llegó es lo mismo. Antes se calculaba con el monto vigente y
--         podía salir negativo (revisión de T14).
alter table public.comprobantes
  add column if not exists recibido numeric(10,2) check (recibido > 0);

--         Al insertar siempre nace vacía: es dinero y nadie lo escribe al subir (ni la vía vieja de
--         la clienta, comprobantes_insert_propios). _comprobantes_antes_insertar (0047) limpia las
--         demás columnas de la revisión; esta la limpia aquí para no redefinirla.
create or replace function public._comprobantes_recibido()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.recibido := null;
    return new;
  end if;
  if old.estado_revision = 'en_revision' and new.estado_revision = 'rechazado' and new.faltante > 0 then
    select nullif(greatest(pg.monto - new.faltante, 0), 0) into new.recibido
      from public.pagos pg where pg.id = new.pago_id;
    -- 0048 (T15): con lo que ya llegó de este pago ofrecido o pagado (una «pago_incompleto» que no
    -- está cancelada ni sin efecto), lo recibido es acumulado y no baja: si bajara, R bajaría y lo
    -- ofrecido no, y la bolsa quedaría negativa (I7). El panel lo explica al rechazar: el monto
    -- incluye lo que ya se le devolvió. rechazar_revision se deshace entera.
    -- 0048 (T18b): con el pedido ya cancelado, igual: toda cancelación ya ofreció lo recibido (la
    -- compensación de la cancelación, sin pago_id, lo incluye) aunque no haya «pago_incompleto».
    if coalesce(new.recibido, 0) < public._recibido_de_pago(new.pago_id)
       and (exists (select 1 from public.compensaciones k
                     where k.pago_id = new.pago_id and k.causa = 'pago_incompleto'
                       and k.estado not in ('cancelada', 'sin_efecto'))
            or exists (select 1 from public.pagos pg
                         join public.pedidos pe on pe.id = pg.pedido_id
                        where pg.id = new.pago_id and pe.estado = 'cancelado')) then
      raise exception 'FALTANTE_INVALIDO';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public._comprobantes_recibido() from public, anon, authenticated, service_role;
drop trigger if exists trg_comprobantes_recibido on public.comprobantes;
create trigger trg_comprobantes_recibido
  before insert or update on public.comprobantes
  for each row execute function public._comprobantes_recibido();

-- Las rondas ya rechazadas: con el monto de hoy (sin clientas en producción; en local, las de prueba).
update public.comprobantes c
   set recibido = pg.monto - c.faltante
  from public.pagos pg
 where pg.id = c.pago_id and c.estado_revision = 'rechazado' and c.faltante > 0
   and c.recibido is null and pg.monto > c.faltante;

-- §10.1 · _recibido_de_pago y _recibido_sin_registrar (nuevas): lo que la clienta ya transfirió
--         en un pago sin aprobar con una ronda rechazada por «monto incompleto». Regla única de
--         «lo que falta» (B3-bis T23; src/lib/mi-pedido/reglas.ts, rondaConFaltante; mi_pedido
--         de la 0047): por pago, la ronda rechazada más reciente que tenga faltante, aunque
--         después haya rondas rechazadas por otro motivo; de ella, lo que llegó
--         (comprobantes.recibido, §10.0). Al aprobarse el resto, el pago cuenta como aprobado
--         con su total y aquí vale 0. Un pago cerrado sin aprobar sigue contando: el dinero
--         llegó. Internas: las usan _bolsa y _compensaciones_tope (§5), cancelar_pedido_panel
--         (§3), _compensar_recibido (§10.1b) y, por _bolsa, toda cancelación.
create or replace function public._recibido_de_pago(p_pago_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (select 1 from public.pagos pg where pg.id = p_pago_id and pg.estado <> 'aprobado') then
      coalesce((select c.recibido from public.comprobantes c
                 where c.pago_id = p_pago_id and c.estado_revision = 'rechazado' and c.faltante > 0
                 order by c.ronda desc, c.id desc
                 limit 1), 0)
    else 0 end;
$$;
revoke all on function public._recibido_de_pago(uuid) from public, anon, authenticated, service_role;

create or replace function public._recibido_sin_registrar(p_pedido_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(public._recibido_de_pago(pg.id)), 0)
    from public.pagos pg
   where pg.pedido_id = p_pedido_id and pg.estado <> 'aprobado';
$$;
revoke all on function public._recibido_sin_registrar(uuid) from public, anon, authenticated, service_role;

-- §10.1b · _compensar_recibido (nueva, interna): ofrece como «pago_incompleto» lo que llegó de
--          un pago que ya no se va a cobrar (vencido o cerrado), menos lo que ya se le ofreció
--          de ese pago, con el tope de la bolsa. Opciones de _opciones_devolucion (reembolso o
--          saldo a favor). Con p_avisar, su correo compensacion_ofrecida; sin él, lo lleva el
--          aviso de quien llama. El pedido ya está bloqueado por quien llama.
--          Solo hay una viva por pago (uq_compensaciones_pago_causa, 0036). Si ya hay una y ella
--          todavía no elige, crece con lo nuevo (otra ronda incompleta ya cancelado, §10.1c) y el
--          correo se repite con el monto nuevo; si ya eligió o ya se le pagó, no se toca: lo nuevo
--          se queda en la bolsa (I7 cuadra) y «Por atender» lo muestra cuando se cierre.
--          B4-bis T15 (revisión, ronda 2): con el pedido CANCELADO el tope es Bp menos lo que la
--          tienda se quedó al cancelar, porque la compensación de la cancelación (sin pago_id, de
--          _bolsa_caida) ya incluyó todo lo demás de R, también lo recibido de este pago, y la
--          resta de arriba no la ve. Lo que se quedó: lo retenido por la pena L2 (el mismo v_ret de
--          _bolsa_caida, calculado aquí sin llamarla: esa deja sin efecto las ofertas de retraso) y,
--          en la revocación total de la clienta con lo de existencia ya enviado, el envío aparte que
--          sí se prestó (el mismo v_extra de _cancelacion_clienta, A.1.1). Así solo se ofrece lo que
--          no entró en esa compensación: lo que llegó después, o lo recibido de un cargo que
--          _vencer_preventa dejó sin compensar. Antes, un mixto vencido con la pena y luego
--          cancelado por la clienta volvía a ofrecer lo del cargo al cerrarlo (doble pago).
create or replace function public._compensar_recibido(
  p_pedido_id uuid, p_pago_id uuid, p_nota text, p_avisar boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  b      record;
  v_rec  numeric;
  v_comp uuid;
  v_viva record;
  v_pe   record;      -- 0048 (T15, ronda 2)
  v_tope numeric;     -- 0048 (T15, ronda 2)
begin
  v_rec := public._recibido_de_pago(p_pago_id)
         - coalesce((select sum(k.monto_de_pago + k.monto_de_saldo) from public.compensaciones k
                      where k.pago_id = p_pago_id and k.causa = 'pago_incompleto'
                        and k.estado not in ('cancelada', 'sin_efecto', 'propuesta')), 0);
  if v_rec <= 0 then
    return null;
  end if;
  select * into b from public._bolsa(p_pedido_id);
  v_tope := b.bp;
  -- 0048 (T15, ronda 2): ya cancelado, sin lo que la tienda se quedó al cancelar.
  select pe.estado, pe.cancelado_origen, pe.existencia_enviada_en into v_pe
    from public.pedidos pe where pe.id = p_pedido_id;
  if v_pe.estado = 'cancelado' then
    -- Lo retenido por L2: la consulta de _bolsa_caida (0036), igual.
    v_tope := v_tope - (
      select greatest(0,
               coalesce(sum(i.anticipo_monto), 0)
               - coalesce((select sum(k.monto_de_pago + k.monto_de_saldo)
                             from public.compensaciones k
                            where k.pedido_id = p_pedido_id
                              and k.estado not in ('cancelada','sin_efecto','propuesta')
                              and exists (select 1
                                            from public.compensacion_renglones cr
                                            join public.pedido_items x on x.id = cr.pedido_item_id
                                           where cr.compensacion_id = k.id
                                             and x.cancelacion_causa = 'no_liquidado')), 0))
        from public.pedido_items i
       where i.pedido_id = p_pedido_id and i.cancelacion_causa = 'no_liquidado');
    -- El envío aparte que sí se prestó, que la revocación total no devuelve (_cancelacion_clienta).
    if v_pe.cancelado_origen = 'clienta' and v_pe.existencia_enviada_en is not null then
      v_tope := v_tope - coalesce((select sum(coalesce(g.monto_recibido, g.monto)) from public.pagos g
                                    where g.pedido_id = p_pedido_id and g.concepto = 'envio_extra'
                                      and g.estado = 'aprobado'), 0);
    end if;
  end if;
  v_rec := least(v_rec, v_tope);
  if v_rec <= 0 then
    return null;
  end if;
  select k.id, k.estado, k.monto_de_pago into v_viva
    from public.compensaciones k
   where k.pago_id = p_pago_id and k.causa = 'pago_incompleto' and k.estado not in ('cancelada', 'sin_efecto')
   for update;
  if v_viva.id is not null then
    if v_viva.estado <> 'esperando_eleccion' then
      return null;
    end if;
    v_comp := v_viva.id;
    update public.compensaciones
       set monto_de_pago = monto_de_pago + v_rec,
           nota = concat_ws(' · ', nota, p_nota),
           actualizado_en = now()
     where id = v_comp;
    if p_avisar then
      perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
        jsonb_build_object('compensacion_id', v_comp),
        'comp_of:' || v_comp || ':' || (v_viva.monto_de_pago + v_rec), now() + interval '7 days');
    end if;
    return v_comp;
  end if;
  v_comp := public._crear_compensacion(p_pedido_id, 'pago_incompleto',
              public._opciones_devolucion(p_pedido_id), v_rec, 0, p_pago_id, null,
              'esperando_eleccion', p_nota);
  if p_avisar then
    perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
      jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
  end if;
  return v_comp;
end;
$$;
revoke all on function public._compensar_recibido(uuid, uuid, text, boolean)
  from public, anon, authenticated, service_role;

-- §10.1c · trg_comprobantes_recibido_cancelado (nuevo; revisión de T14): con el pedido ya
--          cancelado, una ronda rechazada por «monto incompleto» (un tardío) puede subir lo que
--          llegó. Lo nuevo se le ofrece en seguida como «pago_incompleto», con su correo
--          (_compensar_recibido descuenta lo que ya se le ofreció de ese pago, lo topa con la
--          bolsa y, si ya hay una sin elegir, la hace crecer). Antes se quedaba en la bolsa:
--          «Por atender» no lo ve mientras haya otra compensación abierta. AFTER y por fila: al
--          final de la sentencia ya se ven todas las filas de la ronda, así que la segunda fila de
--          la misma ronda ya no encuentra nada que ofrecer. rechazar_revision (0047) ya bloqueó
--          pago → pedido. Si después se reactiva el pedido, aprobar_revision (§10.3) la deja sin
--          efecto.
create or replace function public._comprobantes_recibido_cancelado()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ped uuid;
begin
  select pg.pedido_id into v_ped
    from public.pagos pg
    join public.pedidos pe on pe.id = pg.pedido_id
   where pg.id = new.pago_id and pe.estado = 'cancelado';
  if v_ped is not null then
    perform public._compensar_recibido(v_ped, new.pago_id,
              'Lo que llegó en un comprobante después de cancelar', true);
  end if;
  return null;
end;
$$;
revoke all on function public._comprobantes_recibido_cancelado() from public, anon, authenticated, service_role;
drop trigger if exists trg_comprobantes_recibido_cancelado on public.comprobantes;
create trigger trg_comprobantes_recibido_cancelado
  after update on public.comprobantes
  for each row
  when (old.estado_revision = 'en_revision' and new.estado_revision = 'rechazado' and new.faltante > 0)
  execute function public._comprobantes_recibido_cancelado();

-- §10.2 · liberar_reservas_vencidas: copia COMPLETA de la 0047 (0047:278-459), con
--         los cambios marcados «-- 0048 (T14)». La selección, la marca «Me escribió a
--         tiempo» y la espera de 72 h sin intentos (0047, D2 y D3) no cambian.
--         Al cancelar, lo recibido en rondas de «monto incompleto» nace como la
--         compensación «pago_incompleto» y cancelado_plazo la lleva
--         (datos.compensacion_id y datos.recibido): sus opciones van en el mismo correo.
--         «-- 0048 (T15)»: y datos.reactivable, si un tardío todavía lo reactiva
--         (_pedido_reactivable, §10.8): solo entonces el correo le dice que no elija.
--         «-- 0048 (B7-ter T1, 2)» (T&C 4.2: «Te enviamos un recordatorio por correo 24 horas antes de
--         que venza tu plazo»): si el recordatorio del pago inicial por transferencia se encoló vivo y el
--         del plazo vigente no se entregó (la pausa de los avisos lo detuvo, caducó o falló), no se
--         cancela: el plazo se recorre 24 horas con un recordatorio nuevo, como el saldo de una preventa
--         (AVISO_NO_ENTREGADO de _vencer_preventa), hasta dos veces; a la tercera se cancela. Cada
--         recorrido deja RECORDATORIO_NO_ENTREGADO en procesos_incidencias. Sin un recordatorio vivo (la
--         tienda apagada lo encola descartado, «inactivo») vence como siempre.
--         Revisión de B7-ter T1: el pedido que se cancela tras recorrerlo ya no dice «plazo de 48 h».
create or replace function public.liberar_reservas_vencidas()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r_pedido  record;
  r_item    record;
  v_cont    int := 0;
  v_pend    int;
  v_bloq    int;
  v_horas_t int := public._plazo('transferencia_horas')::int;
  v_horas_m int := public._plazo('mercadopago_horas')::int;
  -- 0047: espera después de vencer el plazo cuando la clienta ya no puede subir
  -- (D2), y lo que el aviso cuenta del pago inicial.
  v_espera   int := coalesce(public._plazo('sin_intentos_espera_horas'), 72)::int;
  v_pago_ini uuid;
  v_rech     int;
  v_sin      boolean;
  v_subio    boolean;
  v_comp     uuid;    -- 0048 (T14)
  b          record;  -- 0048 (T14)
  v_vence    timestamptz;  -- 0048 (B7-ter T1, 2)
  v_nuevo    timestamptz;  -- 0048 (B7-ter T1, 2)
  -- 0048 (B7-quater T1, [4]): desde cuándo está encendida la tienda (null si está apagada) y cuántas horas
  -- antes del plazo sale el recordatorio.
  v_activado timestamptz := case when coalesce((public._config('pedido_confiable') ->> 'activo')::boolean, false)
                                 then (public._config('pedido_confiable') ->> 'activado_en')::timestamptz end;
  v_h_rec    int := coalesce(public._plazo('recordatorio_horas_antes'), 24)::int;
begin
  for r_pedido in
    select p.id, p.metodo_pago,
           p.creado_en  -- 0048 (B7-quater T1, [4])
      from public.pedidos p
     where p.estado in ('pendiente_pago', 'por_validar')
       -- 0034: nunca un pedido con un pago ya aprobado.
       and not exists (select 1 from public.pagos pg
                        where pg.pedido_id = p.id and pg.estado = 'aprobado')
       -- 0035/0036: nunca con una ronda abierta (I6).
       and not exists (select 1
                         from public.comprobantes c
                         join public.pagos pg on pg.id = c.pago_id
                        where pg.pedido_id = p.id and pg.estado = 'pendiente'
                          and pg.tipo = 'transferencia_manual'
                          and c.estado_revision = 'en_revision')
       and (
             -- (A) transferencia: pago inicial pendiente, con monto y sin cerrar, vencido…
             (p.metodo_pago = 'transferencia_manual'
              and (exists (select 1 from public.pagos pg
                            where pg.pedido_id = p.id and pg.estado = 'pendiente'
                              and pg.tipo = 'transferencia_manual'
                              and coalesce(pg.concepto, 'completo') in ('completo', 'anticipo')
                              and pg.monto > 0 and pg.cerrado_en is null
                              -- 0047: con la marca «Me escribió a tiempo» nunca vence solo (D3)…
                              and pg.clienta_escribio_en is null
                              -- 0047: …y sin intentos espera 72 h más tras el plazo (D2).
                              and coalesce(pg.vence_en, p.creado_en + make_interval(hours => v_horas_t))
                                    + case when public._pago_sin_subida(pg.id)
                                           then make_interval(hours => v_espera)
                                           else interval '0' end < now())
                   -- …o legado: sin pago pendiente (rechazo de antes de la 0036).
                   or (not exists (select 1 from public.pagos pg
                                    where pg.pedido_id = p.id and pg.estado = 'pendiente')
                       and p.creado_en < now() - make_interval(hours => v_horas_t))))
             -- (B) Mercado Pago sin pagar (mapa §2.3: también con preventa).
          or (p.metodo_pago = 'mercadopago' and p.estado = 'pendiente_pago'
              and exists (select 1 from public.pagos pg
                           where pg.pedido_id = p.id and pg.estado = 'pendiente'
                             and pg.tipo = 'mercadopago'
                             and coalesce(pg.vence_en, p.creado_en + make_interval(hours => v_horas_m)) < now()))
             -- (C) contra entrega: 72 h corridas (A.1.2).
          or (p.metodo_pago = 'contra_entrega' and p.estado = 'pendiente_pago'
              and exists (select 1 from public.pagos pg
                           where pg.pedido_id = p.id and pg.estado = 'pendiente'
                             and pg.tipo = 'contra_entrega'
                             and coalesce(pg.vence_en, public._vence_contra_entrega(p.creado_en)) < now()))
           )
     order by p.creado_en
     for update of p skip locked
  loop
    begin
      -- A.6: también se bloquea el pago pendiente. Si una subida lo tiene (el
      -- INSERT en comprobantes toma FOR KEY SHARE), el pedido queda para la
      -- siguiente corrida.
      select count(*) into v_pend
        from public.pagos where pedido_id = r_pedido.id and estado = 'pendiente';
      select count(*) into v_bloq
        from (select 1 from public.pagos
               where pedido_id = r_pedido.id and estado = 'pendiente'
               order by id
               for update skip locked) x;
      if v_bloq < v_pend then continue; end if;

      -- Con el pedido y sus pagos bloqueados se vuelve a mirar: pudo llegar un
      -- comprobante, una aprobación, una extensión o la marca después de la búsqueda.
      if exists (select 1 from public.pagos
                  where pedido_id = r_pedido.id and estado = 'aprobado')
         or exists (select 1
                      from public.comprobantes c
                      join public.pagos pg on pg.id = c.pago_id
                     where pg.pedido_id = r_pedido.id and pg.estado = 'pendiente'
                       and pg.tipo = 'transferencia_manual'
                       and c.estado_revision = 'en_revision')
         -- 0047: plazo vivo, la marca, o sin intentos y aún dentro de la espera (D2, D3).
         or exists (select 1 from public.pagos g
                     where g.pedido_id = r_pedido.id and g.estado = 'pendiente'
                       and (g.vence_en >= now() or g.clienta_escribio_en is not null
                            or (g.tipo = 'transferencia_manual' and g.vence_en is not null
                                and public._pago_sin_subida(g.id)
                                and g.vence_en + make_interval(hours => v_espera) >= now()))) then
        continue;
      end if;

      -- 0047: (A/H2) lo que cuenta el aviso, del pago inicial de transferencia
      -- (contado o anticipo, el más reciente): sus rondas rechazadas que gastan
      -- intento (no «monto incompleto»), si se quedó sin intentos y si subió
      -- algún comprobante, de cualquier estado (B3-bis T19). Se toma antes de cancelar.
      select g.id into v_pago_ini
        from public.pagos g
       where g.pedido_id = r_pedido.id and g.estado = 'pendiente'
         and g.tipo = 'transferencia_manual'
         and coalesce(g.concepto, 'completo') in ('completo', 'anticipo')
       order by g.creado_en desc, g.id desc
       limit 1;
      select count(distinct c.ronda) into v_rech
        from public.comprobantes c
       where c.pago_id = v_pago_ini and c.estado_revision = 'rechazado'
         and coalesce(c.tipo_rechazo, 'otro') <> 'monto_incompleto';
      v_sin := v_pago_ini is not null and public._pago_sin_subida(v_pago_ini);
      v_subio := exists (select 1 from public.comprobantes c where c.pago_id = v_pago_ini);

      -- 0048 (B7-ter T1, 2; T&C 4.2): el recordatorio del plazo vigente no salió (pausa de los avisos,
      -- caducó o falló) y sí se encoló vivo alguno: se recorre el plazo, hasta dos veces.
      -- 0048 (B7-quater T1, [4]): también si nunca se encoló (el proceso que lo programa falló o no corrió)
      -- con la tienda encendida: solo queda fuera el pedido que nació con la tienda apagada (antes de
      -- activado_en) o cuyo plazo no daba para el recordatorio de 24 h antes (tocaba antes del pedido).
      if r_pedido.metodo_pago = 'transferencia_manual' and v_pago_ini is not null then
        select g.vence_en into v_vence from public.pagos g where g.id = v_pago_ini;
        if (exists (select 1 from public.avisos a
                     where a.tipo = 'recordatorio_pago' and a.datos ->> 'pago_id' = v_pago_ini::text
                       and a.ultimo_error is distinct from 'inactivo')
            or (r_pedido.creado_en >= v_activado                                          -- 0048 (B7-quater T1, [4])
                and v_vence - make_interval(hours => v_h_rec) >= r_pedido.creado_en))      -- 0048 (B7-quater T1, [4])
           and not exists (select 1 from public.avisos a
                            where a.tipo = 'recordatorio_pago'
                              and a.clave_idem = 'rec:' || v_pago_ini || ':' || extract(epoch from v_vence)::bigint
                              and a.enviado_en is not null and a.descartado_en is null and a.rebotado_en is null)
           and (select count(*) from public.procesos_incidencias i
                 where i.pedido_id = r_pedido.id and i.proceso = 'liberar_reservas_vencidas'
                   and i.error = 'RECORDATORIO_NO_ENTREGADO:recordatorio_pago:' || v_pago_ini) < 2 then
          v_nuevo := now() + make_interval(hours => coalesce(public._plazo('recordatorio_horas_antes'), 24)::int);
          -- recordatorio_en = ahora: programar_recordatorios no encola otro para este plazo (misma clave).
          update public.pagos set vence_en = v_nuevo, recordatorio_en = now() where id = v_pago_ini;
          perform public._encolar_aviso(r_pedido.id, 'recordatorio_pago', 'clienta',
                    jsonb_strip_nulls(jsonb_build_object('pago_id', v_pago_ini,
                                                         'sin_subida', case when v_sin then true end)),
                    'rec:' || v_pago_ini || ':' || extract(epoch from v_nuevo)::bigint, v_nuevo, now());
          insert into public.procesos_incidencias (proceso, pedido_id, error)
          values ('liberar_reservas_vencidas', r_pedido.id,
                  'RECORDATORIO_NO_ENTREGADO:recordatorio_pago:' || v_pago_ini);
          continue;
        end if;
      end if;

      -- Libera la reserva de contado solo si el pedido aún la sostiene (0033),
      -- en orden de variante_id (§3.1).
      if not exists (select 1 from public.pagos
                      where pedido_id = r_pedido.id
                        and estado in ('aprobado', 'rechazado')) then
        for r_item in
          select variante_id, sum(cantidad)::int as cantidad
            from public.pedido_items
           where pedido_id = r_pedido.id and es_preventa = false and variante_id is not null
           group by variante_id
           order by variante_id
        loop
          perform 1 from public.inventario where variante_id = r_item.variante_id for update;
          update public.inventario
             set stock_reservado = greatest(0, stock_reservado - r_item.cantidad), actualizado_en = now()
           where variante_id = r_item.variante_id;
        end loop;
      end if;

      -- 0034: devuelve el saldo a favor usado y el uso de cupón.
      perform public.reponer_credito_pedido(r_pedido.id);

      -- El aviso propio (cancelado_plazo) sustituye al genérico de 3f.
      perform set_config('saskesita.aviso_especifico', 'on', true);
      update public.pedidos
         set estado = 'cancelado',
             cancelado_origen = 'plazo',
             motivo_cancelacion = case r_pedido.metodo_pago
               when 'contra_entrega' then 'Venció el apartado de 72 h de contra entrega'
               when 'mercadopago' then 'Venció el plazo de 24 h para pagar con Mercado Pago'
               -- 0048 (revisión de B7-ter T1, 2): si se recorrió (arriba), el plazo ya no fue de 48 h.
               else case when exists (select 1 from public.procesos_incidencias i
                                       where i.pedido_id = r_pedido.id and i.proceso = 'liberar_reservas_vencidas'
                                         and i.error = 'RECORDATORIO_NO_ENTREGADO:recordatorio_pago:' || v_pago_ini)
                         then 'Venció el plazo para subir el comprobante (se recorrió porque su recordatorio no salió)'
                         else 'Venció el plazo de 48 h para subir el comprobante' end
             end,
             cancelado_en = now()
       where id = r_pedido.id;
      perform set_config('saskesita.aviso_especifico', 'off', true);

      -- 0048 (T14; T&C 4.6, 4.7 y 9.2): lo que llegó en rondas de «monto incompleto» se le
      -- devuelve: nace «pago_incompleto» (reembolso o saldo a favor, _opciones_devolucion),
      -- ligada al pago inicial para que reactivar (aprobar_revision, §10.3) la anule mientras
      -- no se haya pagado. Bp de _bolsa: aquí no hay pagos aprobados, así que R es lo
      -- recibido sin registrar; el saldo aplicado ya volvió con reponer_credito_pedido (Sr).
      v_comp := null;
      select * into b from public._bolsa(r_pedido.id);
      if b.bp > 0 then
        v_comp := public._crear_compensacion(r_pedido.id, 'pago_incompleto',
                    public._opciones_devolucion(r_pedido.id), b.bp, 0, v_pago_ini, null,
                    'esperando_eleccion', 'Venció el plazo con un pago incompleto');
      end if;

      -- Mercado Pago no tiene pago tardío por comprobante: sin tardio_hasta.
      -- 0047: (A/H2) más rondas_rechazadas, sin_intentos y subio; si nunca subió
      -- nada, solo {tardio_hasta}, como antes.
      perform public._encolar_aviso(r_pedido.id, 'cancelado_plazo', 'clienta',
        jsonb_strip_nulls(jsonb_build_object(
          'tardio_hasta', case when r_pedido.metodo_pago <> 'mercadopago'
                               then now() + make_interval(days => public._plazo('tardio_dias')::int) end,
          'rondas_rechazadas', nullif(v_rech, 0),
          'sin_intentos', case when v_sin then true end,
          'subio', case when v_subio then true end,
          -- 0048 (T14): la compensación de lo recibido y cuánto es (un solo correo).
          'compensacion_id', v_comp,
          'recibido', case when v_comp is not null then b.bp end,
          -- 0048 (T15): si un tardío todavía lo reactiva (la guarda de aprobar_revision): solo así
          -- el correo dice «si todavía quieres tu pedido, no elijas». Con saldo a favor o cupón
          -- devueltos (credito_devuelto) ya no se reactiva.
          'reactivable', case when v_comp is not null
                                   and public._pedido_reactivable(r_pedido.id, v_pago_ini) then true end)),
        'cancel_plazo:' || r_pedido.id, now() + interval '48 hours');

      v_cont := v_cont + 1;
    exception when others then
      -- Un pedido que falla no deshace la corrida (§3.1 «Cron»).
      insert into public.procesos_incidencias(proceso, pedido_id, error)
      values ('liberar_reservas_vencidas', r_pedido.id, sqlerrm);
    end;
  end loop;

  return v_cont;
end;
$$;
revoke all on function public.liberar_reservas_vencidas() from public, anon, authenticated;

-- §10.3 · aprobar_revision: copia COMPLETA de la 0047 (0047:792-989), con los cambios
--         marcados «-- 0048 (T14)». Reactivar un pedido cancelado por plazo (T&C 4.7):
--         - la compensación «pago_incompleto» de ese mismo pago no impide reactivar;
--         - si sigue sin pagarse (por elegir, reembolso por transferir o saldo pendiente de
--           cuenta), al reactivar queda cancelada: ese dinero pasa al pedido;
--         - si ya se le pagó (transferido o saldo a favor emitido), ese dinero ya no es parte
--           del pago: se reactiva solo si lo recibido en total menos lo devuelto cubre el pago
--           (si no, RECIBIDO_YA_DEVUELTO y el panel usa «Registrar el pago y compensar»), y el
--           excedente se mide sin lo devuelto (revisión de T14: T&C 4.7 sin acotar si paga
--           completo otra vez; la regla queda como decisión pendiente para el abogado).
--         Lo mismo en TODA aprobación «surtir» de un pago con «pago_incompleto», no solo al
--         reactivar: tras revertir la pena de una preventa (_revertir_pena_preventa, 0036) el
--         pedido vuelve abierto y la de lo que llegó del saldo seguía viva (la tienda pagaba dos
--         veces). En «registrar y compensar» de un cancelado, lo nuevo es lo recibido menos lo que
--         ya se le ofreció de ese pago (la «pago_incompleto» sigue y no se devuelve dos veces).
--         «-- 0048 (T15)»: la guarda de reactivación es _pedido_reactivable (§10.8), la misma que
--         leen los correos y «Mi pedido»; y lo que se anula queda en la bitácora (ANULAR_RECIBIDO),
--         con aviso a la tienda si ya estaba «por transferir».
--         «-- 0048 (T16)» (B4-bis): «registrar y compensar» con el pedido abierto ya no cancela todo
--         si lo de existencia salió (o el pedido va en camino): PEDIDO_ESTADO_NO_VALIDABLE (T&C 8.3).
create or replace function public.aprobar_revision(
  p_pago_id uuid,
  p_comprobante_ids uuid[],
  p_monto_recibido numeric,
  p_referencia text,
  p_modo text default 'surtir',
  p_fecha_transferencia date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago      record;
  v_ped       record;
  v_ronda     uuid[];
  v_recibido  numeric := round(p_monto_recibido, 2);
  v_ref       text := nullif(btrim(coalesce(p_referencia, '')), '');
  v_hoy       date := (now() at time zone 'America/Mexico_City')::date;
  v_abierto   boolean;
  v_a_tiempo  boolean;
  v_res       jsonb;
  v_b         record;
  v_comp      uuid;
  v_excedente uuid;
  v_causa     text;
  v_origen    text;
  v_sobra     numeric;
  v_estado    public.estado_pedido;
  v_fecha     date;  -- 0047: la del panel o la guardada al adjuntar
  v_devuelto  numeric := 0;  -- 0048 (T14)
  v_ofrecido  numeric := 0;  -- 0048 (T14)
  v_anuladas  jsonb;         -- 0048 (T15)
  v_anulada   jsonb;         -- 0048 (T15)
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;
  -- 0047: la fecha futura ya no es MOTIVO_INVALIDO: la revisa FECHA_TRANSFERENCIA_INVALIDA (abajo).
  if p_modo is null or p_modo not in ('surtir', 'registrar_y_compensar')
     or p_monto_recibido is null or p_monto_recibido <> v_recibido
     or char_length(coalesce(v_ref, '')) > 120 then
    raise exception 'MOTIVO_INVALIDO';
  end if;

  -- Locks (§3.1): pago → pedido → comprobantes.
  -- 0047: también la fecha guardada al adjuntar y el día del pedido.
  select id, pedido_id, tipo, concepto, estado, monto, vence_en, fecha_transferencia into v_pago
    from public.pagos where id = p_pago_id for update;
  if not found then raise exception 'PAGO_INEXISTENTE'; end if;
  if v_pago.tipo <> 'transferencia_manual' then raise exception 'METODO_NO_VALIDABLE_MANUALMENTE'; end if;
  select id, estado, cancelado_origen, cancelado_en, credito_devuelto, creado_en,
         existencia_enviada_en  -- 0048 (T16)
    into v_ped
    from public.pedidos where id = v_pago.pedido_id for update;
  select coalesce(array_agg(c.id order by c.id), '{}') into v_ronda
    from (select id from public.comprobantes
           where pago_id = p_pago_id and estado_revision = 'en_revision'
           order by id for update) c;

  if cardinality(v_ronda) = 0 or v_pago.estado <> 'pendiente' then
    return jsonb_build_object('ok', false, 'ya_revisado', true);
  end if;
  if v_ronda is distinct from (select coalesce(array_agg(distinct x order by x), '{}')
                                 from unnest(p_comprobante_ids) x) then
    raise exception 'REVISION_CAMBIO';
  end if;
  if v_recibido < v_pago.monto then raise exception 'MONTO_INSUFICIENTE'; end if;
  -- uq_pagos_referencia_aprobada (3a) lo impediría al aprobar; se avisa antes.
  if v_ref is not null and exists (select 1 from public.pagos
                                    where tipo = 'transferencia_manual' and estado = 'aprobado'
                                      and referencia_externa = v_ref) then
    raise exception 'REFERENCIA_REPETIDA';
  end if;

  -- 0047 (A/H12, D5): vale la del panel o, si no, la que se guardó al adjuntar;
  -- va del día del pedido a hoy (hora del Centro).
  -- La guardada al adjuntar solo se revisa donde cuenta (tardío o compensar): así no
  -- traba «✓ Aprobar» de un pedido abierto, que no pide fecha ni deja corregirla.
  v_fecha := coalesce(p_fecha_transferencia, v_pago.fecha_transferencia);
  if (v_fecha > v_hoy or v_fecha < (v_ped.creado_en at time zone 'America/Mexico_City')::date)
     and (p_fecha_transferencia is not null or v_ped.estado = 'cancelado'
          or p_modo = 'registrar_y_compensar') then
    raise exception 'FECHA_TRANSFERENCIA_INVALIDA';
  end if;

  v_abierto := v_ped.estado <> 'cancelado';
  if p_modo = 'registrar_y_compensar' and v_abierto and not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- 0048 (T16; T&C 8.3: el 100 % «si todavía no enviamos tu pedido»): con el pedido abierto, compensar
  -- es una caída total (_caida_total) que devuelve todo. Con lo de existencia ya enviado o entregado (o
  -- el pedido ya en camino) la clienta conserva esas piezas y el pedido quedaba en «Paquete por volver»
  -- esperando un paquete que no vuelve: la misma guarda que cancelar_pedido_panel (§3.1).
  -- 0048 (T18b): las salidas que sí existen: aprobar el pago («surtir») y devolver la preventa con la
  -- revocación cuando se reciba (marcar_devolucion_recibida), o rechazar la ronda antes de que la
  -- clienta cancele.
  if p_modo = 'registrar_y_compensar' and v_abierto
     and (v_ped.estado in ('enviado', 'en_reparto', 'entregado')
          or (v_ped.existencia_enviada_en is not null
              and exists (select 1 from public.pedido_items i
                           where i.pedido_id = v_ped.id and i.cancelado_en is null and not i.es_preventa))) then
    raise exception 'PEDIDO_ESTADO_NO_VALIDABLE';
  end if;
  -- A.5 (COH-27): solo hay fecha, sin hora; el mismo día del vencimiento cuenta a tiempo.
  -- 0047: con v_fecha (la del panel o la guardada al adjuntar).
  v_a_tiempo := v_fecha is not null and v_pago.vence_en is not null
    and v_fecha <= (v_pago.vence_en at time zone 'America/Mexico_City')::date;

  update public.pagos
     set monto_recibido = v_recibido,
         referencia_externa = coalesce(v_ref, referencia_externa),
         fecha_transferencia = v_fecha  -- 0047: ya trae la guardada si el panel no mandó otra
   where id = p_pago_id;

  -- ── registrar_y_compensar ──
  if p_modo = 'registrar_y_compensar' then
    -- 0047 (A/H12, D5): compensar (tardío o abierto) pide la fecha de la transferencia.
    if v_fecha is null then raise exception 'FALTA_FECHA_TRANSFERENCIA'; end if;
    if v_abierto then
      -- T18: se cae todo mientras el pago sigue pendiente, para que
      -- cancelar_pedido libere la reserva (0034:590-593).
      perform public._caida_total(v_ped.id, 'panel', 'Pago registrado y compensado desde el panel');
    end if;
    select cancelado_origen into v_origen from public.pedidos where id = v_ped.id;
    -- Se aprueba sin tocar el inventario; trg_pagos_sincroniza_comprobantes acepta la ronda.
    update public.pagos set estado = 'aprobado' where id = p_pago_id;
    update public.pedidos set requiere_reembolso = true where id = v_ped.id;
    v_causa := case
      when v_abierto then 'cancelacion_con_pago'
      when v_origen = 'proveedor' then 'proveedor'
      when v_origen = 'clienta' then 'revocacion'
      when v_origen = 'plazo' and v_a_tiempo then 'cancelacion_con_pago'
      else 'pago_tardio' end;
    select * into v_b from public._bolsa(v_ped.id);
    -- 0048 (T14): lo que ya se le ofreció de este pago («pago_incompleto», pagada o no) sigue
    -- y no se devuelve otra vez (con la pena de una preventa, Bp no lo topa).
    select coalesce(sum(k.monto_de_pago + k.monto_de_saldo), 0) into v_ofrecido
      from public.compensaciones k
     where k.pedido_id = v_ped.id and k.pago_id = p_pago_id and k.causa = 'pago_incompleto'
       and k.estado not in ('cancelada', 'sin_efecto', 'propuesta');
    v_comp := public._crear_compensacion(
      v_ped.id, v_causa, array['reembolso', 'credito'],
      case when v_abierto then v_b.bp else least(v_recibido - v_ofrecido, v_b.bp) end,  -- 0048 (T14)
      0, p_pago_id, null, 'esperando_eleccion', null);
    perform public._encolar_aviso(v_ped.id, 'compensacion_ofrecida', 'clienta',
      jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
    return jsonb_build_object('ok', true, 'modo', p_modo, 'compensacion_id', v_comp, 'causa', v_causa);
  end if;

  -- ── surtir ──
  -- Guarda de reactivación (§3.6, I5).
  -- 0048 (T15): la misma de antes (con la excepción de T14: la «pago_incompleto» de este mismo pago
  -- no estorba), ahora en _pedido_reactivable (§10.8), que también dice al correo cancelado_plazo, a
  -- «compensacion_ofrecida» y a «Mi pedido» si elegir cierra la reactivación.
  if not v_abierto and not public._pedido_reactivable(v_ped.id, p_pago_id) then
    raise exception 'NO_REACTIVABLE';
  end if;
  -- 0047 (A/H12, D5): reactivar un tardío (o compensarlo si ya no hay piezas) pide la fecha.
  if not v_abierto and v_fecha is null then raise exception 'FALTA_FECHA_TRANSFERENCIA'; end if;
  -- 0048 (T14; T&C 4.7): lo que llegó antes de cancelar y ya se le devolvió (transferido o como
  -- saldo a favor) ya no es parte de este pago. Se aprueba si lo recibido en total menos lo
  -- devuelto cubre el pago (volvió a transferir el total); si no, se explica y el panel usa
  -- «Registrar el pago y compensar», que devuelve lo que falta (Bp). Vale al reactivar y también
  -- con el pedido abierto (tras revertir la pena de una preventa, revisión de T14).
  select coalesce(sum(k.monto_de_pago + k.monto_de_saldo), 0) into v_devuelto
    from public.compensaciones k
   where k.pedido_id = v_ped.id and k.pago_id = p_pago_id and k.causa = 'pago_incompleto'
     and k.estado in ('transferido', 'credito_emitido');
  if v_recibido - v_devuelto < v_pago.monto then
    raise exception 'RECIBIDO_YA_DEVUELTO';
  end if;

  if v_pago.concepto = 'envio_extra' then
    -- A.1.1: el envío aparte de lo de existencia; el pedido sigue en preventa_anticipo.
    update public.pagos set estado = 'aprobado' where id = p_pago_id;
    perform set_config('saskesita.aviso_especifico', 'on', true);
    update public.pedidos
       set existencia_lista_envio_en = coalesce(existencia_lista_envio_en, now()),
           estado = case when estado = 'por_validar' then 'preventa_anticipo'::public.estado_pedido
                         else estado end
     where id = v_ped.id;
    perform set_config('saskesita.aviso_especifico', 'off', true);
  elsif v_pago.concepto = 'saldo' then
    v_res := public.validar_pago_saldo(p_pago_id, true);
  else
    v_res := public.validar_pago(p_pago_id, true);
  end if;

  if coalesce((v_res->>'requiere_reembolso')::boolean, false) then
    -- Cancelado sin piezas para reactivar: el dinero entró y se compensa.
    v_causa := case when v_a_tiempo then 'cancelacion_con_pago' else 'pago_tardio' end;
    select * into v_b from public._bolsa(v_ped.id);
    v_comp := public._crear_compensacion(
      v_ped.id, v_causa, array['reembolso', 'credito'],
      least(v_recibido, v_b.bp), 0, p_pago_id, null, 'esperando_eleccion', null);
    perform public._encolar_aviso(v_ped.id, 'compensacion_ofrecida', 'clienta',
      jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
    return jsonb_build_object('ok', true, 'modo', p_modo, 'reactivado', false,
                              'compensacion_id', v_comp, 'causa', v_causa);
  end if;

  if not v_abierto then
    -- T16: reactivado; deja de verse como cancelado.
    update public.pedidos
       set cancelado_origen = null, cancelado_en = null, cancelado_por = null, motivo_cancelacion = null
     where id = v_ped.id;
  end if;
  -- 0048 (T14): lo recibido de este pago pasa al pedido (reactivado, o abierto otra vez tras
  -- revertir la pena): su compensación sin pagar (aunque ya haya elegido reembolso) queda sin
  -- efecto; nada se cobra ni devuelve dos veces. El pedido ya está bloqueado (orden de locks de
  -- _compensaciones_tope).
  -- 0048 (T15): con rastro. Lo anulado (y en qué estado estaba) queda en la bitácora
  -- (ANULAR_RECIBIDO) y, si ya estaba «por transferir», la tienda recibe «no lo transfieras»
  -- (tienda_reembolso_por_transferir con datos.anulado): la dueña podía estar transfiriéndolo en el
  -- banco mientras la auxiliar aprobaba. La tarjeta del panel lo advierte antes de aprobar.
  with antes as (
    select k.id, k.estado, k.monto_de_pago + k.monto_de_saldo as monto
      from public.compensaciones k
     where k.pedido_id = v_ped.id and k.pago_id = p_pago_id and k.causa = 'pago_incompleto'
       and k.estado in ('esperando_eleccion', 'por_transferir', 'credito_pendiente_cuenta')
     order by k.id
       for update),
  anuladas as (
    update public.compensaciones k
       set estado = 'cancelada',
           nota = concat_ws(' · ', k.nota, 'Sin efecto: el pago se completó y ese dinero pasó al pedido'),
           actualizado_en = now()
      from antes a
     where k.id = a.id
    returning a.id, a.estado, a.monto)
  select coalesce(jsonb_agg(jsonb_build_object('compensacion_id', x.id, 'estado', x.estado, 'monto', x.monto)
                            order by x.id), '[]'::jsonb)
    into v_anuladas
    from anuladas x;
  if jsonb_array_length(v_anuladas) > 0 then
    insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
    values ('pedidos', v_ped.id, 'ANULAR_RECIBIDO',
            jsonb_build_object('compensaciones', v_anuladas),
            jsonb_build_object('pago_id', p_pago_id, 'reactivado', not v_abierto,
                               'motivo', 'El pago se completó y ese dinero pasó al pedido'));
    for v_anulada in
      select x from jsonb_array_elements(v_anuladas) x where x->>'estado' = 'por_transferir'
    loop
      perform public._encolar_aviso(v_ped.id, 'tienda_reembolso_por_transferir', 'tienda',
        jsonb_build_object('compensacion_id', (v_anulada->>'compensacion_id')::uuid, 'anulado', true),
        'tienda_reemb_anulado:' || (v_anulada->>'compensacion_id'), now() + interval '7 days');
    end loop;
  end if;

  -- Pago de más (A.5, RL-23): se le avisa y elige; en un anticipo puede
  -- abonarlo al saldo (si cabe en lo que le falta pagar).
  -- 0048 (T14): sin lo que ya se le devolvió de este pago (no se devuelve dos veces).
  v_sobra := v_recibido - v_devuelto - v_pago.monto;
  if v_sobra > 0 then
    v_excedente := public._crear_compensacion(
      v_ped.id, 'excedente',
      case when v_pago.concepto = 'anticipo'
                and v_sobra <= (select coalesce(sum(saldo_monto), 0) from public.pedido_items
                                 where pedido_id = v_ped.id and es_preventa and cancelado_en is null)
           then array['abonar_saldo', 'reembolso', 'credito']
           else array['reembolso', 'credito'] end,
      v_sobra, 0, p_pago_id, null, 'esperando_eleccion', null);
    perform public._encolar_aviso(v_ped.id, 'pago_de_mas', 'clienta',
      jsonb_build_object('compensacion_id', v_excedente, 'monto', v_sobra),
      'excedente:' || v_excedente, now() + interval '7 days');
  end if;

  select estado into v_estado from public.pedidos where id = v_ped.id;
  return jsonb_build_object('ok', true, 'modo', p_modo, 'estado', v_estado,
                            'reactivado', not v_abierto, 'excedente_id', v_excedente);
end;
$$;
revoke all on function public.aprobar_revision(uuid, uuid[], numeric, text, text, date) from public, anon, authenticated;
grant execute on function public.aprobar_revision(uuid, uuid[], numeric, text, text, date) to authenticated;

-- §10.4 · _cancelar_renglones_preventa: copia COMPLETA de la 0036 (0036:5602-5826), con
--         los cambios marcados «-- 0048 (T14)»:
--         - el proveedor cancela con el pedido aún en pendiente_pago y un primer pago
--           incompleto: lo recibido se compensa (antes se caía sin compensación porque R era 0);
--         - si ya no queda preventa (solo lo de existencia), el saldo se cierra y lo que llegó
--           de él se ofrece (_compensar_recibido), antes de compensar los renglones revocados
--           para que no se coma el saldo a favor aplicado (revisión de T14);
--         - si el saldo baja (revocación parcial) y tenía una ronda de «monto incompleto»: lo
--           que llegó no cambia (comprobantes.recibido) y lo que falta baja con el saldo; si lo
--           que llegó ya cubre el saldo nuevo, el saldo se liquida con eso y lo de más es un
--           excedente (como aprobar_revision, A.5).
--         - «-- 0048 (T15)»: si ya no queda preventa, el cargo pendiente del envío aparte se cierra
--           junto con el saldo, antes de compensar los renglones: lo que llegó de él se ofrece
--           primero (trg_pagos_cerrado_recibido, §10.7) y no se come el saldo a favor aplicado.
--           «-- 0048 (T15, ronda 2)»: en la revocación de la clienta, lo que llegó del saldo y del
--           cargo se ofrece sin correo suelto (marca saskesita.recibido_sin_aviso): «Cancelaste tu
--           compra», de la misma transacción, ya lo lista. Antes le llegaban dos por el mismo dinero.
--         - «-- 0048 (T13)»: al pedido y al correo «Cancelamos tu pedido» llega una
--           etiqueta fija por causa (proveedor y retraso, T&C 6.10 y 6.11), no p_motivo, que
--           era texto libre del panel (cancelar_preventa_renglones y cancelar_preventa_producto
--           de la 0040): ahora es la nota interna y solo queda en la compensación.
--         La llaman cancelar_preventa_renglones, _cancelacion_clienta (revocación) y la
--         cancelación por producto de la 0040; sin rol, como siempre.
create or replace function public._cancelar_renglones_preventa(
  p_pedido_id uuid, p_item_ids uuid[], p_causa text, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p     public.pedidos;
  v_ids   uuid[];
  v_u     uuid[];
  v_v     numeric;
  v_dp    numeric;
  v_ds    numeric;
  v_comp  uuid;
  v_conv  int := 0;
  v_total boolean;
  v_saldo numeric;
  v_pago  uuid;
  v_prev  text;
  v_env   uuid;
  b       record;
  k       record;
  v_rec   numeric;   -- 0048 (T14)
  v_exc   uuid;      -- 0048 (T14)
  v_cerr  uuid[];    -- 0048 (T14)
  v_sin_prev boolean;  -- 0048 (T14)
  v_marca text;        -- 0048 (T15, ronda 2)
  -- 0048 (T13): lo que lee la clienta en «Cancelamos tu pedido» es una etiqueta fija por causa
  -- (T&C 6.10 y 6.11); p_motivo es la nota interna del panel y solo va a la compensación.
  -- 0048 (T17): la del retraso es neutral; T&C 6.11 no dice que el proveedor no la surtió.
  v_etiqueta text := case p_causa
    when 'proveedor' then 'El proveedor canceló tu preventa.'
    when 'retraso'   then 'Tu preventa se retrasó más de 90 días de la fecha estimada.'
    else p_motivo end;
begin
  if p_causa is null or p_causa not in ('proveedor', 'retraso', 'revocacion') then
    return jsonb_build_object('ok', false, 'error', 'MOTIVO_INVALIDO');
  end if;
  select array_agg(distinct x order by x) into v_ids from unnest(p_item_ids) as x where x is not null;
  if v_ids is null then
    return jsonb_build_object('ok', false, 'error', 'RENGLON_INVALIDO');
  end if;

  -- Orden de locks (§3.1): pagos → pedido.
  perform 1 from public.pagos where pedido_id = p_pedido_id order by id for update;
  select * into v_p from public.pedidos where id = p_pedido_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'PEDIDO_INEXISTENTE'); end if;

  if exists (select 1 from unnest(v_ids) as x(id)
              where not exists (select 1 from public.pedido_items i
                                 where i.id = x.id and i.pedido_id = p_pedido_id and i.es_preventa)) then
    return jsonb_build_object('ok', false, 'error',
             case when p_causa = 'revocacion' then 'SOLO_PREVENTA_CANCELABLE' else 'RENGLON_INVALIDO' end);
  end if;

  -- Idempotente: los mismos renglones ya cancelados por la misma causa.
  if not exists (select 1 from public.pedido_items i where i.id = any (v_ids) and i.cancelado_en is null) then
    if not exists (select 1 from public.pedido_items i
                    where i.id = any (v_ids) and i.cancelacion_causa is distinct from p_causa) then
      return jsonb_build_object('ok', true, 'ya_cancelado', true, 'total', v_p.estado = 'cancelado',
               'compensacion_id', (select cr.compensacion_id from public.compensacion_renglones cr
                                    where cr.pedido_item_id = v_ids[1]),
               'convertidas', 0);
    end if;
    return jsonb_build_object('ok', false, 'error', 'RENGLON_INVALIDO');
  end if;
  if exists (select 1 from public.pedido_items i where i.id = any (v_ids) and i.cancelado_en is not null) then
    return jsonb_build_object('ok', false, 'error', 'RENGLON_INVALIDO');
  end if;

  if v_p.estado = 'por_validar' then
    return jsonb_build_object('ok', false, 'error', 'HAY_COMPROBANTE_EN_REVISION');
  end if;
  if v_p.estado = 'pendiente_pago' then
    if p_causa = 'revocacion' then
      return jsonb_build_object('ok', false, 'error', 'SOLO_PREVENTA_CANCELABLE');
    end if;
    -- §9.5: sin dinero recibido (R = 0) se cae el pedido entero y sin compensación;
    -- un comprobante tardío (≤ 7 días) se compensa después con esta causa.
    update public.pedido_items set cancelado_en = now(), cancelacion_causa = p_causa, saldo_monto = 0
     where id = any (v_ids);
    perform public._caida_total(p_pedido_id, p_causa, v_etiqueta);  -- 0048 (T13): la etiqueta, no la nota
    -- 0048 (T14; T&C 6.13 y 9.2): con lo recibido de un primer pago incompleto (R > 0 por
    -- _recibido_sin_registrar) se compensa como la caída total de abajo, sin renglones: sin el
    -- 10 % extra, igual que el comprobante tardío de este mismo caso (aprobar_revision).
    select * into b from public._bolsa_caida(p_pedido_id);
    if b.bp > 0 then
      v_comp := public._crear_compensacion(p_pedido_id, p_causa, array['reembolso', 'credito'],
                  b.bp, 0, null, null, 'esperando_eleccion', p_motivo);
      perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
                jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
    end if;
    return jsonb_build_object('ok', true, 'total', true, 'compensacion_id', v_comp, 'convertidas', 0);  -- 0048 (T14)
  end if;
  if v_p.estado <> 'preventa_anticipo' then
    return jsonb_build_object('ok', false, 'error', 'RENGLON_YA_LLEGO');
  end if;
  if p_causa <> 'revocacion'
     and exists (select 1 from public.pedido_items i
                  where i.id = any (v_ids) and i.llegada_registrada_en is not null) then
    return jsonb_build_object('ok', false, 'error', 'RENGLON_YA_LLEGO');
  end if;

  v_total := not exists (select 1 from public.pedido_items i
                          where i.pedido_id = p_pedido_id and i.cancelado_en is null
                            and not (i.id = any (v_ids)));
  if v_total and p_causa = 'revocacion' then
    -- La cancelación del pedido completo por la clienta es de 3e (_cancelar_pedido_interno).
    return jsonb_build_object('ok', false, 'error', 'SOLO_PREVENTA_CANCELABLE');
  end if;

  -- Ofertas de retraso vivas sobre estos renglones (§9.5; A.2; COH-15).
  for k in
    select c.id,
           not exists (select 1 from public.compensacion_renglones cr2
                        where cr2.compensacion_id = c.id and not (cr2.pedido_item_id = any (v_ids))) as solo_estos
      from public.compensaciones c
     where c.pedido_id = p_pedido_id and c.causa = 'retraso'
       and c.estado in ('propuesta', 'esperando_eleccion')
       and exists (select 1 from public.compensacion_renglones cr
                    where cr.compensacion_id = c.id and cr.pedido_item_id = any (v_ids))
     order by c.id
  loop
    -- En una caída total por retraso tampoco se convierte: la oferta seguiría con causa
    -- 'retraso' y _caida_total (vía _bolsa_caida, 3b) la dejaría sin efecto con su aviso
    -- ya mandado. La compensación total de abajo cubre esos renglones.
    if p_causa = 'revocacion' or not k.solo_estos or (v_total and p_causa = 'retraso') then
      -- La revocación no lleva bono: la oferta queda sin efecto. Si cubría otros
      -- renglones, esos regresan al detector y estos se compensan abajo.
      update public.pedido_items i set retraso_ofrecido_en = null
        from public.compensacion_renglones cr
       where cr.compensacion_id = k.id and cr.pedido_item_id = i.id and not (i.id = any (v_ids));
      update public.compensaciones set estado = 'sin_efecto', actualizado_en = now() where id = k.id;
      delete from public.compensacion_renglones where compensacion_id = k.id;
    else
      -- §9.5: la oferta se CONVIERTE a esta causa (conserva montos y bono) y se ofrece ya.
      update public.compensaciones
         set causa = p_causa, opciones = array_remove(opciones, 'esperar'), estado = 'esperando_eleccion',
             nota = concat_ws(' · ', nota, p_motivo), actualizado_en = now()
       where id = k.id;
      perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
                jsonb_build_object('compensacion_id', k.id), 'comp_of:' || k.id, now() + interval '7 days');
      v_conv := v_conv + 1;
    end if;
  end loop;

  update public.pedido_items set cancelado_en = now(), cancelacion_causa = p_causa, saldo_monto = 0
   where id = any (v_ids);
  perform public._soltar_apartados(v_ids);
  -- fase 5: repartir_fila

  -- Renglones sin compensación viva (las convertidas ya los cubren).
  delete from public.compensacion_renglones cr
   using public.compensaciones c
   where cr.compensacion_id = c.id and cr.pedido_item_id = any (v_ids)
     and c.estado in ('cancelada', 'sin_efecto');
  select array_agg(i.id order by i.id), coalesce(sum(i.anticipo_monto), 0) into v_u, v_v
    from public.pedido_items i
   where i.id = any (v_ids)
     and not exists (select 1 from public.compensacion_renglones cr where cr.pedido_item_id = i.id);

  if v_total then
    -- §9.5: no queda nada → caída total y compensación TOTAL que incluye el envío.
    -- pedido_item_ids = los renglones: el bono (si está activo) va solo sobre V (A.4).
    perform public._caida_total(p_pedido_id, p_causa, v_etiqueta);  -- 0048 (T13): la etiqueta, no la nota
    -- Bolsa de la caída total (3b, mapa §3.2): sin lo que retuvo L2. Después de _caida_total
    -- es idempotente (las ofertas de retraso ya quedaron sin efecto) y Bp no cambia.
    select * into b from public._bolsa_caida(p_pedido_id);
    if b.bp > 0 then
      v_comp := public._crear_compensacion(p_pedido_id, p_causa, array['reembolso', 'credito'],
                  b.bp, 0, null, v_u, 'esperando_eleccion', p_motivo);
    end if;
  else
    -- 0048 (T14): ¿ya no queda preventa? Se sabe antes de compensar los renglones.
    v_sin_prev := not exists (select 1 from public.pedido_items i
                               where i.pedido_id = p_pedido_id and i.es_preventa and i.cancelado_en is null);
    if v_sin_prev then
      -- T12: solo queda lo de existencia, que ya está pagado: el saldo se cierra.
      -- 0048 (T14; T&C 8.3): lo que ya llegó de ese saldo en rondas de «monto incompleto» se le
      -- ofrece (reembolso o saldo a favor), con su propio correo. Va ANTES de compensar los
      -- renglones (revisión de T14): esos salen de Bp y luego de Bs, y si lo recibido siguiera en
      -- Bp lo adelantado saldría de ese dinero en vez del saldo a favor aplicado y lo recibido
      -- quedaría topado por lo que sobra.
      -- 0048 (T15): también el cargo del envío aparte que sigue pendiente y sin ronda abierta (lo
      -- mismo que cerraría _cerrar_envio_extra abajo, pero ANTES de compensar los renglones, por la
      -- misma razón). Lo que llegó de él lo ofrece trg_pagos_cerrado_recibido (§10.7) al cerrarlo, y
      -- también lo del saldo: el ciclo de abajo ya no encuentra nada nuevo (es idempotente).
      -- 0048 (T15, ronda 2): en la revocación, sin correo suelto por ese dinero: «Cancelaste tu
      -- compra» (_cancelacion_clienta, misma transacción) ya lo lista. La marca vale solo aquí.
      v_marca := current_setting('saskesita.recibido_sin_aviso', true);
      if p_causa = 'revocacion' then
        perform set_config('saskesita.recibido_sin_aviso', 'on', true);
      end if;
      with cerrados as (
        update public.pagos pg set cerrado_en = now(), cerrado_motivo = 'sistema'
         where pg.pedido_id = p_pedido_id and pg.estado = 'pendiente' and pg.cerrado_en is null
           and (pg.concepto = 'saldo'
                or (pg.concepto = 'envio_extra'  -- 0048 (T15)
                    and not exists (select 1 from public.comprobantes c
                                     where c.pago_id = pg.id and c.estado_revision = 'en_revision')))
        returning pg.id, pg.concepto)
      select coalesce(array_agg(id order by id) filter (where concepto = 'saldo'), '{}') into v_cerr from cerrados;
      perform set_config('saskesita.recibido_sin_aviso', coalesce(v_marca, ''), true);  -- 0048 (T15, ronda 2)
      foreach v_pago in array v_cerr loop
        perform public._compensar_recibido(p_pedido_id, v_pago,
                  'Lo que llegó del saldo de una preventa que ya no se cobra',
                  p_causa <> 'revocacion');  -- 0048 (T15, ronda 2): ídem
      end loop;
      v_pago := null;
    end if;

    if v_u is not null then
      select * into b from public._bolsa(p_pedido_id);
      v_dp := least(v_v, b.bp);
      v_ds := least(v_v - v_dp, b.bs);
      if v_dp + v_ds > 0 then
        v_comp := public._crear_compensacion(p_pedido_id, p_causa, array['reembolso', 'credito'],
                    v_dp, v_ds, null, v_u, 'esperando_eleccion', p_motivo);
      end if;
    end if;

    if v_sin_prev then  -- 0048 (T14): antes, la misma consulta de arriba
      -- T12: solo queda lo de existencia, que ya está pagado (el saldo se cerró arriba).
      perform public._cerrar_envio_extra(p_pedido_id);
      -- Lo de existencia ya salió con el envío extra: el envío original ya no se presta
      -- (COH-03), sin bono. También con la revocación (3e): lo único que no se devuelve
      -- es el envío extra que sí se prestó (A.1.1; _cerrar_envio_extra no lo toca).
      if v_p.existencia_enviada_en is not null then
        select * into b from public._bolsa(p_pedido_id);
        v_dp := least(coalesce(v_p.envio_costo, 0), b.bp);
        v_ds := least(coalesce(v_p.envio_costo, 0) - v_dp, b.bs);
        if v_dp + v_ds > 0 then
          v_env := public._crear_compensacion(p_pedido_id, 'envio_no_prestado', array['reembolso', 'credito'],
                     v_dp, v_ds, null, null, 'esperando_eleccion', 'El envío no se prestó');
          perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
                    jsonb_build_object('compensacion_id', v_env), 'comp_of:' || v_env, now() + interval '7 days');
        end if;
      end if;
      -- Su aviso es compensacion_ofrecida (abajo): sin el genérico de 3f («liquidaste tu preventa»).
      v_prev := current_setting('saskesita.aviso_especifico', true);
      perform set_config('saskesita.aviso_especifico', 'on', true);
      update public.pedidos set estado = 'pagado' where id = p_pedido_id;
      -- T14 en la misma transacción: ya no queda nada por mandar (n.º 20); la guía es la de lo de existencia.
      if v_p.existencia_enviada_en is not null then
        update public.pedidos set estado = 'enviado', guia_tracking = coalesce(guia_tracking, guia_existencia)
         where id = p_pedido_id;
      end if;
      perform set_config('saskesita.aviso_especifico', coalesce(v_prev, ''), true);
    else
      select id into v_pago
        from public.pagos
       where pedido_id = p_pedido_id and concepto = 'saldo' and estado = 'pendiente' and cerrado_en is null
       order by creado_en desc
       limit 1;
      select coalesce(sum(saldo_monto), 0) into v_saldo
        from public.pedido_items
       where pedido_id = p_pedido_id and es_preventa and cancelado_en is null;
      if v_pago is not null then
        -- 0048 (T14): lo que ya llegó de este saldo (ronda de «monto incompleto») no cambia al bajar.
        v_rec := public._recibido_de_pago(v_pago);
        if v_rec > 0 and v_rec >= v_saldo then
          -- 0048 (T14): lo que llegó ya cubre el saldo nuevo: se liquida con eso y lo de más es un
          -- excedente que ella elige cómo recibir (como aprobar_revision, A.5).
          update public.pagos set monto = v_saldo, monto_recibido = v_rec where id = v_pago;
          perform public._aprobar_saldo_preventa(v_pago);
          if v_rec > v_saldo then
            v_exc := public._crear_compensacion(p_pedido_id, 'excedente', array['reembolso', 'credito'],
                       v_rec - v_saldo, 0, v_pago, null, 'esperando_eleccion', null);
            perform public._encolar_aviso(p_pedido_id, 'pago_de_mas', 'clienta',
              jsonb_build_object('compensacion_id', v_exc, 'monto', v_rec - v_saldo),
              'excedente:' || v_exc, now() + interval '7 days');
          end if;
        else
        -- Ya estaba lista: el saldo baja; si queda en 0, se liquida sola.
        update public.pagos set monto = v_saldo where id = v_pago;
        -- 0048 (T14): lo que falta baja con el saldo (la ronda vigente de la regla única de
        -- B3-bis T23), así «Mi pedido» y los correos piden lo justo.
        if v_rec > 0 then
          update public.comprobantes c set faltante = v_saldo - v_rec
           where c.pago_id = v_pago and c.estado_revision = 'rechazado' and c.faltante > 0
             and c.ronda = (select c2.ronda from public.comprobantes c2
                             where c2.pago_id = v_pago and c2.estado_revision = 'rechazado'
                               and c2.faltante > 0
                             order by c2.ronda desc, c2.id desc
                             limit 1);
        end if;
        if v_saldo = 0 then
          perform public._aprobar_saldo_preventa(v_pago);
        end if;
        end if;  -- 0048 (T14)
      elsif v_p.preventa_lista_en is null
        and not exists (select 1 from public.pedido_items i
                         where i.pedido_id = p_pedido_id and i.es_preventa and i.cancelado_en is null
                           and i.llegada_registrada_en is null) then
        perform public._paso_lista(p_pedido_id);
      end if;
    end if;
  end if;

  if v_comp is not null and p_causa <> 'revocacion' then
    perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
              jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
  end if;
  return jsonb_build_object('ok', true, 'total', v_total, 'compensacion_id', v_comp, 'convertidas', v_conv);
end;
$$;
revoke all on function public._cancelar_renglones_preventa(uuid, uuid[], text, text)
  from public, anon, authenticated, service_role;

-- §10.5 · _vencer_preventa: copia COMPLETA de la 0036 (0036:5169-5395), con el cambio marcado
--         «-- 0048 (T14)»: al vencer el saldo de una preventa (con pena o sin ella), lo que ya
--         llegó de ese saldo en rondas de «monto incompleto» nace como «pago_incompleto» y va
--         en el aviso preventa_vencida (antes se quedaba en la bolsa sin compensar). Se ofrece
--         antes de leer la bolsa, así lo adelantado sale del dinero y del saldo a favor como antes
--         (revisión de T14). Ni B2 ni B5 la redefinen (§1.1 del plan); B5 la cita al «recorrer».
--         Sin rol, como siempre.
create or replace function public._vencer_preventa(p_pedido_id uuid, p_pago_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p        public.pedidos;
  v_pg       public.pagos;
  v_gracia   int := public._plazo('gracia_liquidar_dias')::int;
  v_liquidar int := public._plazo('liquidar_dias')::int;
  v_pena     jsonb;
  v_faltan   text[];
  v_nuevo    timestamptz;
  v_n        int;
  v_retener  boolean;
  v_c        uuid[];
  v_r0       uuid[];
  v_v        numeric;
  v_exc      numeric;
  v_envio    numeric;
  v_monto    numeric;
  v_queda    boolean;
  v_salio    boolean;
  v_dp       numeric;
  v_ds       numeric;
  v_comp     uuid;
  v_comps    uuid[] := '{}';
  v_prev     text;
  b          record;
  r          record;
begin
  -- Orden de locks: pago → pedido. SKIP LOCKED: lo que otra operación tiene
  -- tomado (una subida de comprobante, una cancelación) queda para la siguiente corrida.
  if p_pago_id is not null then
    select * into v_pg from public.pagos where id = p_pago_id for update skip locked;
    if not found then return 'omitido'; end if;
  end if;
  -- Los demás pagos pendientes (el cargo envio_extra que cierra _cerrar_envio_extra)
  -- también van antes del pedido; si uno está tomado, queda para la siguiente corrida.
  select count(*) into v_n
    from public.pagos g
   where g.pedido_id = p_pedido_id and g.estado = 'pendiente' and g.id is distinct from p_pago_id;
  if v_n > (select count(*) from (select g.id from public.pagos g
                                   where g.pedido_id = p_pedido_id and g.estado = 'pendiente'
                                     and g.id is distinct from p_pago_id
                                   order by g.id
                                     for update skip locked) x) then
    return 'omitido';
  end if;
  select * into v_p from public.pedidos where id = p_pedido_id for update skip locked;
  if not found or v_p.estado <> 'preventa_anticipo' then return 'omitido'; end if;

  -- Revalida con todo bloqueado.
  if p_pago_id is not null then
    if v_pg.pedido_id <> p_pedido_id or v_pg.concepto <> 'saldo' or v_pg.estado <> 'pendiente'
       or v_pg.cerrado_en is not null or v_pg.vence_en is null
       or v_pg.vence_en + make_interval(days => v_gracia) >= now()
       or exists (select 1 from public.comprobantes c
                   where c.pago_id = p_pago_id and c.estado_revision = 'en_revision') then
      return 'omitido';
    end if;
  elsif v_p.preventa_lista_en is null
     or v_p.preventa_lista_en >= now() - make_interval(days => v_liquidar + v_gracia)
     or exists (select 1 from public.pagos g
                 where g.pedido_id = p_pedido_id and g.concepto = 'saldo'
                   and g.estado = 'pendiente' and g.cerrado_en is null) then
    return 'omitido';
  end if;

  v_pena := public._pena_preventa(p_pedido_id, p_pago_id);

  -- A.3, COH-02: si lo único que falla son los avisos, se recorre el plazo y no se cancela.
  if (v_pena ->> 'recorrer')::boolean then
    v_faltan := array(select jsonb_array_elements_text(v_pena -> 'faltan'));
    v_n := (v_pena ->> 'recorridos')::int + 1;
    v_nuevo := case when 'preventa_llego' = any (v_faltan)
                    then public._fin_de_dia(now() + make_interval(days => v_liquidar))
                    else public._fin_de_dia(now() + interval '48 hours') end;
    update public.pagos set vence_en = v_nuevo, recordatorio_en = null where id = p_pago_id;
    if 'preventa_llego' = any (v_faltan) then
      perform public._encolar_aviso(p_pedido_id, 'preventa_llego', 'clienta',
                jsonb_build_object('pago_id', p_pago_id), 'llego:' || p_pago_id || ':r' || v_n,
                now() + make_interval(days => v_liquidar));
    end if;
    -- Recordatorio y gracia del plazo nuevo (la clave del recordatorio es la de programar_recordatorios).
    perform public._encolar_aviso(p_pedido_id, 'recordatorio_liquidar', 'clienta',
              jsonb_build_object('pago_id', p_pago_id),
              'rec:' || p_pago_id || ':' || extract(epoch from v_nuevo)::bigint,
              v_nuevo,
              greatest(now(), v_nuevo - make_interval(hours => public._plazo('recordatorio_liquidar_horas_antes')::int)));
    perform public._encolar_aviso(p_pedido_id, 'gracia_liquidar', 'clienta',
              jsonb_build_object('pago_id', p_pago_id), 'gracia:' || p_pago_id || ':r' || v_n,
              v_nuevo + make_interval(days => v_gracia), v_nuevo);
    insert into public.procesos_incidencias (proceso, pedido_id, error, creado_en)
    values ('vencer_anticipos_preventa', p_pedido_id,
            'AVISO_NO_ENTREGADO:' || array_to_string(v_faltan, ',') || ':' || p_pago_id, now());
    return 'recorrido';
  end if;

  v_retener := (v_pena ->> 'retener')::boolean;

  -- Renglones de preventa activos: con saldo se cancelan; pagados completos se venden.
  select array_agg(i.id order by i.id) filter (where i.saldo_monto > 0),
         array_agg(i.id order by i.id) filter (where i.saldo_monto = 0),
         coalesce(sum(i.anticipo_monto) filter (where i.saldo_monto > 0), 0),
         coalesce(sum(greatest(i.anticipo_monto - coalesce(i.anticipo_minimo, i.anticipo_monto), 0))
                    filter (where i.saldo_monto > 0), 0)
    into v_c, v_r0, v_v, v_exc
    from public.pedido_items i
   where i.pedido_id = p_pedido_id and i.es_preventa and i.cancelado_en is null;
  if v_c is null then return 'omitido'; end if;

  perform public._ofertas_retraso_sin_efecto(v_c, null);
  update public.pedido_items
     set cancelado_en = now(), cancelacion_causa = 'no_liquidado', saldo_monto = 0
   where id = any (v_c);
  perform public._soltar_apartados(v_c);
  -- fase 5: repartir_fila

  v_queda := v_r0 is not null
          or exists (select 1 from public.pedido_items i
                      where i.pedido_id = p_pedido_id and not i.es_preventa and i.cancelado_en is null);
  -- Lo de existencia sale con el envío original: el envío aparte ya no se presta (A.1.1).
  v_comps := v_comps || public._cerrar_envio_extra(p_pedido_id);
  -- Si lo de existencia ya salió con el envío extra y no queda preventa por enviar,
  -- el envío original tampoco se presta (COH-03) y ya no queda nada por mandar (T14 abajo).
  v_salio := v_queda and v_r0 is null and v_p.existencia_enviada_en is not null;
  v_envio := case when v_queda and not v_salio then 0 else coalesce(v_p.envio_costo, 0) end;

  -- 0048 (T14; T&C 8.3 y 9.2): lo que ya llegó del saldo en rondas de «monto incompleto» se le
  -- devuelve (reembolso o saldo a favor, a su elección): la pena de la 6.9 es sobre lo
  -- adelantado, y sin pena el saldo a favor que emite el sistema es solo lo adelantado.
  -- Va ANTES de leer la bolsa (revisión de T14): lo de abajo sale de Bp y luego de Bs; si lo
  -- recibido siguiera en Bp, lo adelantado saldría de ese dinero en vez del saldo a favor
  -- aplicado, y lo recibido quedaría topado por lo que sobra (se perdía el saldo a favor).
  -- Va en el mismo correo (compensacion_ids). Pregunta para el abogado en el runbook.
  if p_pago_id is not null then
    v_comp := public._compensar_recibido(p_pedido_id, p_pago_id,
                'Lo que llegó del saldo de la preventa antes de vencer', false);
    if v_comp is not null then
      v_comps := v_comps || v_comp;
    end if;
    v_comp := null;
  end if;

  select * into b from public._bolsa(p_pedido_id);
  if v_retener then
    -- Pena (decisión 1): se retiene lo adelantado; con el respaldo 'anticipo_minimo',
    -- lo pagado de más sobre el mínimo se compensa (A.3), sin bono.
    if (v_pena ->> 'tope') = 'anticipo_minimo' and v_exc > 0 then
      v_dp := least(v_exc, b.bp);
      v_ds := least(v_exc - v_dp, b.bs);
      if v_dp + v_ds > 0 then
        v_comp := public._crear_compensacion(p_pedido_id, 'no_liquidado', array['reembolso', 'credito'],
                    v_dp, v_ds, null, v_c, 'esperando_eleccion', 'L2: excedente sobre el anticipo mínimo');
        v_comps := v_comps || v_comp;
        select * into b from public._bolsa(p_pedido_id);
      end if;
    end if;
    -- El envío nunca se retiene (COH-03).
    if v_envio > 0 then
      v_dp := least(v_envio, b.bp);
      v_ds := least(v_envio - v_dp, b.bs);
      if v_dp + v_ds > 0 then
        v_comps := v_comps || public._crear_compensacion(p_pedido_id, 'envio_no_prestado',
                     array['reembolso', 'credito'], v_dp, v_ds, null, null, 'esperando_eleccion',
                     'El envío no se prestó');
      end if;
    end if;
  else
    -- Sin pena: lo adelantado (y el envío, si ya no queda nada) va a saldo a favor
    -- que no caduca (RL-18). La clienta no lo eligió: lo emite el sistema.
    v_monto := v_v + v_envio;
    v_dp := least(v_monto, b.bp);
    v_ds := least(v_monto - v_dp, b.bs);
    if v_dp + v_ds > 0 then
      v_comp := public._crear_compensacion(p_pedido_id, 'no_liquidado', array['credito'],
                  v_dp, v_ds, null, v_c, 'esperando_eleccion', 'L2: preventa no liquidada (saldo a favor)');
      update public.compensaciones
         set sin_caducidad = true, opcion_elegida = 'credito', monto_credito = v_dp + v_ds,
             elegido_en = now(), elegido_por = 'sistema', actualizado_en = now()
       where id = v_comp;
      perform public._emitir_credito(v_comp);
      v_comps := v_comps || v_comp;
    end if;
  end if;

  -- Preventas pagadas completas: se venden (consumen su apartado).
  if v_r0 is not null then
    for r in
      select i.variante_id, sum(i.cantidad)::int as c, sum(i.piezas_apartadas)::int as a
        from public.pedido_items i
       where i.id = any (v_r0) and i.variante_id is not null
       group by i.variante_id
       order by i.variante_id
    loop
      update public.inventario
         set stock_actual = stock_actual - r.c,
             stock_reservado = greatest(0, stock_reservado - r.a),
             actualizado_en = now()
       where variante_id = r.variante_id;
      insert into public.movimientos_inventario (variante_id, delta, motivo, pedido_id)
      values (r.variante_id, -r.c, 'venta_web', p_pedido_id);
    end loop;
    update public.pedido_items set piezas_apartadas = 0 where id = any (v_r0);
  end if;

  if p_pago_id is not null then
    update public.pagos
       set cerrado_en = now(),
           cerrado_motivo = case when v_queda then 'mixto_vencido' else 'preventa_vencida' end
     where id = p_pago_id;
    -- 0048 (T14): lo que ya llegó de este saldo se ofreció arriba, antes de leer la bolsa.
  end if;

  v_prev := current_setting('saskesita.aviso_especifico', true);
  perform set_config('saskesita.aviso_especifico', 'on', true);
  if v_queda then
    update public.pedidos set estado = 'pagado' where id = p_pedido_id;
    -- T14 en la misma transacción: ya no queda nada por mandar (n.º 20); la guía es la de lo de existencia.
    if v_salio then
      update public.pedidos set estado = 'enviado', guia_tracking = coalesce(guia_tracking, guia_existencia)
       where id = p_pedido_id;
    end if;
  else
    update public.pedidos
       set estado = 'cancelado', cancelado_origen = 'preventa_vencida', cancelado_en = now(),
           motivo_cancelacion = 'No se liquidó la preventa a tiempo', credito_devuelto = true
     where id = p_pedido_id;
  end if;
  perform set_config('saskesita.aviso_especifico', coalesce(v_prev, ''), true);

  -- existencia_enviada: 3f no dice «te enviamos lo de existencia» si ya salió.
  perform public._encolar_aviso(p_pedido_id,
            case when v_queda then 'preventa_vencida_envio' else 'preventa_vencida' end, 'clienta',
            jsonb_build_object('regla', case when v_retener then 'retener' else 'saldo_a_favor' end,
                               'compensacion_ids', to_jsonb(v_comps),
                               'existencia_enviada', v_p.existencia_enviada_en is not null),
            'vencida:' || p_pedido_id, now() + interval '48 hours');
  return 'vencido';
end;
$$;
revoke all on function public._vencer_preventa(uuid, uuid) from public, anon, authenticated, service_role;

-- §10.6 · _pagos_guarda (función del trigger trg_pagos_guarda, que no cambia): copia COMPLETA
--         de la 0036 (0036:1432-1456), con el cambio marcado «-- 0048 (T14)»: un pago de
--         transferencia se aprueba sin ronda en revisión también cuando lo ya verificado de su
--         ronda de «monto incompleto» (comprobantes.recibido) cubre su monto. Solo lo hacen las
--         funciones internas (el personal no escribe pagos directo desde B1).
create or replace function public._pagos_guarda()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.estado is distinct from old.estado
     and (old.tipo = 'transferencia_manual' or new.tipo = 'transferencia_manual') then
    if old.estado = 'aprobado' then
      raise exception 'PAGO_APROBADO_INMUTABLE';
    end if;
    if new.estado = 'rechazado' then
      raise exception 'RECHAZO_SOLO_POR_COMPROBANTE';
    end if;
    if old.estado = 'pendiente' and new.estado = 'aprobado' and new.monto <> 0
       and not exists (select 1 from public.comprobantes c
                        where c.pago_id = new.id and c.estado_revision = 'en_revision')
       -- 0048 (T14): sin ronda abierta solo si lo que el panel ya verificó en una ronda de
       -- «monto incompleto» cubre el pago (una revocación parcial bajó el saldo y
       -- _cancelar_renglones_preventa lo liquida con eso, §10.4).
       and public._recibido_de_pago(new.id) < new.monto then
      raise exception 'PAGO_SIN_COMPROBANTE';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public._pagos_guarda() from public, anon, authenticated, service_role;

-- §10.7 · trg_pagos_cerrado_recibido (nuevo; B4-bis T15, revisión de T14): un pago que se cierra
--         sin aprobar (cerrado_en) ya no se va a cobrar, así que lo que llegó de él en rondas de
--         «monto incompleto» se le ofrece como «pago_incompleto» (reembolso o saldo a favor), con su
--         correo. Antes el cargo del envío aparte de un mixto se cerraba y ese dinero se quedaba en la
--         bolsa sin ofrecerse. Cubre, sin redefinirlas, las vías que cierran ese cargo:
--         _cerrar_envio_extra (la llaman _paso_lista, _vencer_preventa y _cancelar_renglones_preventa),
--         el cierre «3i» de rechazar_revision, cerrar_revision_sin_aviso (0047) y el cargo vencido que
--         _crear_cargo_envio_extra cierra al pedir otro. _compensar_recibido (§10.1b) resta lo que ya se
--         le ofreció de ese pago y lo topa con la bolsa: es idempotente, así que con el saldo que
--         _vencer_preventa y _cancelar_renglones_preventa ya ofrecieron antes de compensar lo demás no
--         hace nada. AFTER y por fila; quien cierra ya bloqueó pagos → pedido.
--         Revisión de T15 (ronda 2): sin su correo suelto cuando quien cierra lo pide con la marca
--         de la transacción saskesita.recibido_sin_aviso = 'on': la revocación de la clienta
--         (_cancelar_renglones_preventa con causa «revocacion»), cuyo «Cancelaste tu compra» ya
--         lista esta compensación (nace con el mismo creado_en). Así le llega un solo correo.
create or replace function public._pagos_cerrado_recibido()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._compensar_recibido(new.pedido_id, new.id,
            case
              -- 0048 (T18b): el cargo venció y la clienta pidió otro (_crear_cargo_envio_extra): sí se cobra.
              when new.concepto = 'envio_extra' and new.cerrado_motivo = 'envio_extra_vencido'
                then 'Lo que llegó del cargo anterior del envío aparte, que venció (hay un cargo nuevo)'
              when new.concepto = 'envio_extra' then 'Lo que llegó del envío aparte de lo de existencia, que ya no se cobra'
              when new.concepto = 'saldo' then 'Lo que llegó del saldo de una preventa que ya no se cobra'
              else 'Lo que llegó de un pago que se cerró sin aprobar' end,
            coalesce(current_setting('saskesita.recibido_sin_aviso', true), '') <> 'on');  -- 0048 (T15, ronda 2)
  return null;
end;
$$;
revoke all on function public._pagos_cerrado_recibido() from public, anon, authenticated, service_role;
drop trigger if exists trg_pagos_cerrado_recibido on public.pagos;
create trigger trg_pagos_cerrado_recibido
  after update of cerrado_en on public.pagos
  for each row
  when (old.cerrado_en is null and new.cerrado_en is not null and new.estado = 'pendiente')
  execute function public._pagos_cerrado_recibido();

-- §10.8 · _pedido_reactivable (nueva, interna; B4-bis T15): ¿un comprobante tardío todavía reactiva
--         este pedido (T&C 4.7)? Es la guarda de aprobar_revision (§10.3, que ahora la usa): cancelado
--         por plazo, dentro de tardio_dias, sin saldo a favor ni cupón devueltos (credito_devuelto),
--         sin otra compensación viva que la de lo recibido («pago_incompleto») de ese pago, sin
--         renglones cancelados y con un pago que no sea saldo ni envío aparte. p_pago_id es el pago
--         con que se reactivaría; null = cualquiera (un pedido cancelado por plazo solo tiene el
--         inicial). La leen también cancelado_plazo (liberar_reservas_vencidas), el render de los
--         avisos (compensacion_ofrecida) y «Mi pedido» (_mi_pedido_cancelacion): solo si es true
--         dicen «si todavía quieres tu pedido, no elijas» (ELEGIR_CIERRA_REACTIVAR).
create or replace function public._pedido_reactivable(p_pedido_id uuid, p_pago_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select pe.estado = 'cancelado'
       and pe.cancelado_origen is not distinct from 'plazo'
       and pe.cancelado_en >= now() - make_interval(days => public._plazo('tardio_dias')::int)
       and not coalesce(pe.credito_devuelto, false)
       and not exists (select 1 from public.pagos g
                        where g.id = p_pago_id and g.concepto in ('saldo', 'envio_extra'))
       and not exists (select 1 from public.compensaciones k
                        where k.pedido_id = pe.id and k.estado not in ('cancelada', 'sin_efecto')
                          and not (k.causa = 'pago_incompleto'
                                   and (p_pago_id is null or k.pago_id = p_pago_id)))
       and not exists (select 1 from public.pedido_items i
                        where i.pedido_id = pe.id and i.cancelado_en is not null)
      from public.pedidos pe
     where pe.id = p_pedido_id), false);
$$;
revoke all on function public._pedido_reactivable(uuid, uuid) from public, anon, authenticated, service_role;

-- §10.9 · registrar_compensacion_manual: copia COMPLETA de la 0036 (0036:8051-8114), con el cambio
--         marcado «-- 0048 (T15)»: con el pedido vivo, lo recibido sin registrar (ronda de «monto
--         incompleto», §10.1) de un pago que SIGUE ABIERTO (pendiente y sin cerrado_en) no se puede
--         compensar a mano: aprobar_revision lo cuenta al aprobar el resto (se devolvería dos veces). El
--         tope es Bp menos ese dinero, sin lo que ya se le ofreció de ese pago. Lo de un pago cerrado no
--         se resta: ya nació como «pago_incompleto» (§10.7, _vencer_preventa), ya está en Kp y fuera de
--         Bp; restarlo otra vez bloquearía un reclamo legítimo (revisión de T15). Con el pedido
--         cancelado, Bp como antes (lo recibido ya es de ella). B4-bis T18: una reclamación ya
--         repuesta (§13) no se compensa (T&C 7.3: reposición o reembolso). Revisión de B7-ter T1
--         (D-a): la hora del reclamo no puede ser anterior a la compra (FECHA_ANTERIOR_AL_PEDIDO).
--         Mismos permisos.
create or replace function public.registrar_compensacion_manual(
  p_pedido_id uuid, p_causa text, p_monto_de_pago numeric, p_opciones text[], p_nota text,
  p_reclamado_en timestamptz default null, p_devolucion_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v       public.pedidos;
  d       public.devoluciones;
  b       record;
  v_monto numeric := round(p_monto_de_pago, 2);
  v_comp  uuid;
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_causa is null or p_causa not in ('defecto', 'paqueteria', 'cancelacion_con_pago') then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  if v_monto is null or v_monto <= 0 then
    raise exception 'MONTO_INSUFICIENTE';
  end if;
  if char_length(btrim(coalesce(p_nota, ''))) < 5 then
    raise exception 'CONSTANCIA_REQUERIDA';
  end if;
  if p_causa in ('defecto', 'paqueteria') and (p_reclamado_en is null or p_reclamado_en > now()) then
    raise exception 'AVISO_FUTURO';
  end if;

  v := public._bloquear_pedido(p_pedido_id);
  if v.id is null then
    raise exception 'PEDIDO_INEXISTENTE';
  end if;
  -- 0048 (revisión de B7-ter T1, D-a): la hora del reclamo no puede ser anterior a la compra.
  if p_reclamado_en < date_trunc('minute', v.creado_en) then
    raise exception 'FECHA_ANTERIOR_AL_PEDIDO';
  end if;
  if p_opciones is null or cardinality(p_opciones) = 0
     or not (p_opciones <@ public._opciones_devolucion(v.id)) then
    raise exception 'OPCION_NO_DISPONIBLE';
  end if;
  if p_devolucion_id is not null then
    select * into d from public.devoluciones where id = p_devolucion_id and pedido_id = v.id for update;
    -- 0048 (T18): ya repuesta, tampoco (T&C 7.3: reposición o reembolso).
    if not found or d.tipo = 'revocacion' or d.estado in ('compensada', 'rechazada', 'repuesta') then
      raise exception 'OPCION_NO_DISPONIBLE';
    end if;
  end if;

  select * into b from public._bolsa(v.id);
  -- 0048 (T15): con el pedido vivo, sin lo recibido de un pago que sigue abierto y que todavía no se
  -- le ofreció (lo de un pago cerrado ya está en Kp: no se resta dos veces).
  if v_monto > b.bp - (case when v.estado <> 'cancelado' then coalesce((
       select sum(greatest(public._recibido_de_pago(pg.id)
                           - coalesce((select sum(k.monto_de_pago + k.monto_de_saldo)
                                         from public.compensaciones k
                                        where k.pago_id = pg.id and k.causa = 'pago_incompleto'
                                          and k.estado not in ('cancelada', 'sin_efecto', 'propuesta')), 0),
                           0))
         from public.pagos pg
        where pg.pedido_id = v.id and pg.estado = 'pendiente' and pg.cerrado_en is null), 0)
                                  else 0 end) then
    raise exception 'BOLSA_EXCEDIDA';
  end if;

  v_comp := public._crear_compensacion(v.id, p_causa, p_opciones, v_monto, 0, null, null,
                                       'esperando_eleccion', btrim(p_nota));
  update public.compensaciones
     set reclamado_en = p_reclamado_en, devolucion_id = p_devolucion_id, creado_por = auth.uid()
   where id = v_comp;
  if p_devolucion_id is not null then
    update public.devoluciones set estado = 'compensada', compensacion_id = v_comp where id = p_devolucion_id;
  end if;
  perform public._encolar_aviso(v.id, 'compensacion_ofrecida', 'clienta',
    jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
  return v_comp;
end;
$$;
revoke all on function public.registrar_compensacion_manual(uuid, text, numeric, text[], text, timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.registrar_compensacion_manual(uuid, text, numeric, text[], text, timestamptz, uuid)
  to authenticated;

-- <<< 0048 §10

-- >>> 0048 §5 · La bonificación como pago aparte (C/H5, D8)

-- §5.1 · _bolsa: copia COMPLETA de la 0036 (0036:1181-1207), con los cambios
--        marcados «-- 0048:». Una sola definición en el bloque: T4 (C/H3) suma a
--        Kp/Ks lo que retuvo un descuento por daño, y T8 (C/H5) saca de ellas la
--        bonificación. Así lo heredan sin redefinirse _bolsa_caida (y con ella
--        _caida_total y _cancelar_pedido_interno, que con Ks > 0 ya no devuelven
--        S completo), las compensaciones manuales e I7. T14 (§10) suma a R lo
--        recibido en rondas de «monto incompleto» de pagos sin aprobar
--        (_recibido_sin_registrar): así cancelar_pedido_panel, _cancelacion_clienta,
--        la caída total y el plazo lo devuelven. Al aprobarse el resto ese pago
--        cuenta como aprobado con su total y el término vale 0 (sin doble cuenta).
-- §9.6. R = lo aprobado (0048: más lo recibido sin registrar); S = saldo aplicado; Kp/Ks = compensaciones vivas
-- (0048: más lo que retuvo un descuento por daño, de las devoluciones recibidas;
-- sin las bonificaciones, que son un pago aparte);
-- Sr = saldo 'otro' devuelto por reponer_credito_pedido (sin compensación). Suma
-- todas las filas 'otro' del pedido (B2 T3 repone el saldo en varias).
create or replace function public._bolsa(p_pedido_id uuid)
returns table (r numeric, s numeric, kp numeric, ks numeric, sr numeric, bp numeric, bs numeric)
language sql
stable
security definer
set search_path = ''
as $$
  with v as (
    select
      coalesce((select sum(coalesce(g.monto_recibido, g.monto)) from public.pagos g
                 where g.pedido_id = p_pedido_id and g.estado = 'aprobado'), 0)
        -- 0048 (T14): lo que llegó en rondas de «monto incompleto» también se devuelve.
        + public._recibido_sin_registrar(p_pedido_id) as r,
      coalesce((select pe.saldo_aplicado from public.pedidos pe where pe.id = p_pedido_id), 0) as s,
      coalesce((select sum(k.monto_de_pago) from public.compensaciones k
                 where k.pedido_id = p_pedido_id
                   and k.estado not in ('cancelada','sin_efecto','propuesta')
                   and k.causa <> 'bonificacion'), 0)  -- 0048 (C/H5): la bonificación va aparte
        -- 0048 (C/H3): lo retenido del dinero por un daño ya no se puede devolver.
        + coalesce((select sum(d.descuento_retenido_pago) from public.devoluciones d
                     where d.pedido_id = p_pedido_id and d.estado in ('recibida','compensada')), 0) as kp,
      coalesce((select sum(k.monto_de_saldo) from public.compensaciones k
                 where k.pedido_id = p_pedido_id
                   and k.estado not in ('cancelada','sin_efecto','propuesta')
                   and k.causa <> 'bonificacion'), 0)  -- 0048 (C/H5)
        -- 0048 (C/H3): ni lo retenido del saldo.
        + coalesce((select sum(d.descuento_retenido_saldo) from public.devoluciones d
                     where d.pedido_id = p_pedido_id and d.estado in ('recibida','compensada')), 0) as ks,
      coalesce((select sum(coalesce(sf.monto_original, sf.monto)) from public.saldos_a_favor sf
                 where sf.pedido_origen_id = p_pedido_id and sf.origen = 'otro'
                   and not exists (select 1 from public.compensaciones k where k.saldo_id = sf.id)), 0) as sr
  )
  select v.r, v.s, v.kp, v.ks, v.sr, v.r - v.kp, v.s - v.ks - v.sr from v;
$$;
revoke all on function public._bolsa(uuid) from public, anon, authenticated, service_role;

-- §5.2 · _compensaciones_tope (función del trigger trg_compensaciones_tope, que
--        no cambia): copia COMPLETA de la 0036 (0036:1209-1253), con los cambios
--        marcados «-- 0048:». T4 (C/H3): el tope cuenta lo retenido por un daño,
--        igual que _bolsa, así ningún camino lo devuelve. T8 (C/H5): una
--        bonificación no cuenta en el tope (es un pago aparte, como en _bolsa) ni
--        lleva saldo; las demás se miden sin ella. T14 (§10): R cuenta lo
--        recibido en rondas de «monto incompleto», igual que _bolsa.
-- §2.1 trigger 11 e I7, con la bonificación fuera de la bolsa (A.4). Bloquea el
-- pedido antes de contar, así dos compensaciones simultáneas no se pasan.
-- Orden de locks (§3): en un UPDATE la fila de la compensación ya está tomada
-- cuando corre este trigger, así que quien actualice una compensación DEBE
-- bloquear antes el pedido (como _emitir_credito); si no, choca con ella.
create or replace function public._compensaciones_tope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_viva   boolean := new.estado not in ('cancelada','sin_efecto','propuesta');
  v_r      numeric;
  v_s      numeric;
  v_kp     numeric;
  v_ks     numeric;
  v_transf numeric;
  v_sr     numeric;
  v_dp     numeric;  -- 0048 (C/H3)
  v_dsr    numeric;  -- 0048 (C/H3)
begin
  -- 0048 (C/H5): la bonificación va fuera de la bolsa. Se bloquea el pedido igual
  --       (mismo orden de locks) y solo se exige que no lleve saldo: siempre es
  --       dinero (o el saldo que ella elija después, que nace de monto_de_pago).
  if new.causa = 'bonificacion' then
    perform 1 from public.pedidos where id = new.pedido_id for update;
    if new.monto_de_saldo <> 0 then
      raise exception 'BOLSA_EXCEDIDA';
    end if;
    return new;
  end if;
  perform 1 from public.pedidos where id = new.pedido_id for update;
  select coalesce(sum(coalesce(g.monto_recibido, g.monto)), 0) into v_r
    from public.pagos g where g.pedido_id = new.pedido_id and g.estado = 'aprobado';
  -- 0048 (T14): más lo recibido en rondas de «monto incompleto» (como _bolsa, §5.1).
  v_r := v_r + public._recibido_sin_registrar(new.pedido_id);
  select coalesce(pe.saldo_aplicado, 0) into v_s from public.pedidos pe where pe.id = new.pedido_id;
  select coalesce(sum(k.monto_de_pago), 0) + case when v_viva then new.monto_de_pago else 0 end,
         coalesce(sum(k.monto_de_saldo), 0) + case when v_viva then new.monto_de_saldo else 0 end,
         coalesce(sum(k.monto_transferir - k.monto_bonificacion) filter (where k.estado = 'transferido'), 0)
           + case when new.estado = 'transferido'
                  then coalesce(new.monto_transferir, 0) - new.monto_bonificacion else 0 end
    into v_kp, v_ks, v_transf
    from public.compensaciones k
   where k.pedido_id = new.pedido_id and k.id <> new.id
     and k.estado not in ('cancelada','sin_efecto','propuesta')
     and k.causa <> 'bonificacion';  -- 0048 (C/H5): ni en Kp/Ks ni en lo transferido
  select coalesce(sum(coalesce(sf.monto_original, sf.monto)), 0) into v_sr
    from public.saldos_a_favor sf
   where sf.pedido_origen_id = new.pedido_id and sf.origen = 'otro'
     and sf.id is distinct from new.saldo_id
     and not exists (select 1 from public.compensaciones k where k.saldo_id = sf.id and k.id <> new.id);
  -- 0048 (C/H3): lo retenido por un daño (como en _bolsa, §5.1).
  select coalesce(sum(d.descuento_retenido_pago), 0), coalesce(sum(d.descuento_retenido_saldo), 0)
    into v_dp, v_dsr
    from public.devoluciones d
   where d.pedido_id = new.pedido_id and d.estado in ('recibida','compensada');
  -- 0048: v_kp + v_dp y v_ks + v_dsr (antes sin lo retenido); transferido se mide contra
  --       las compensaciones, sin lo retenido.
  if v_kp + v_dp > v_r or v_ks + v_dsr + v_sr > v_s or v_transf > v_kp then
    raise exception 'BOLSA_EXCEDIDA';
  end if;
  return new;
end;
$$;
revoke all on function public._compensaciones_tope() from public, anon, authenticated, service_role;

-- §5.3 · registrar_bonificacion_pedido (nueva; C/H5, D8; T&C 9.4, LFPC 92 y 92 Ter).
--        La administradora la registra cuando la clienta la pide (no de oficio),
--        con el supuesto, el monto, la fecha en que la pidió y una nota. Es un pago
--        aparte: no reduce lo que se devuelve ni choca con el tope (§5.1–§5.2).
--        - Base: lo pagado (R + S de _bolsa, aunque ya se esté devolviendo); R ya
--          trae lo que llegó en rondas rechazadas por «monto incompleto» (T14,
--          _recibido_sin_registrar, §10: misma regla que
--          src/lib/mi-pedido/reglas.ts). Con piezas, a lo más el valor de esas
--          piezas con el descuento del pedido prorrateado (COH-06, igual que el
--          tope del descuento por daño, §4.1).
--        - Monto: de al menos el 20 % de la base a la base completa.
--        - En cualquier estado con algo pagado; se ofrece en dinero y el saldo a
--          favor solo si ella lo elige (_opciones_devolucion).
--        - Idempotente por (pedido, supuesto, reclamado_en): la misma llamada
--          devuelve la misma (uq_compensaciones_bonificacion lo respalda).
--        INSERT directo, no _crear_compensacion: sin bono de preventa y sin
--        compensacion_renglones (su PK por renglón chocaría con otra compensación
--        de la misma pieza). Las piezas y la base van a la bitácora (BONIFICACION).
--        B4-bis T16 (marcado «-- 0048 (T16)»; T&C 9.4 «al menos el 20 % de lo que pagaste»):
--        - con piezas, la base es lo PAGADO por ellas, no su precio: de una preventa sin
--          liquidar, el anticipo; de una cancelada de otro modo que no sea una devolución
--          (la cancelación pone su saldo en 0), también el anticipo;
--        - cada elemento de p_item_ids es UNA pieza: el id repetido elige más piezas del
--          mismo renglón (hasta su cantidad; de más no suben la base). La firma no cambia
--          (la guarda de cadena de la 0049 la nombra);
--        - la cuenta, con una división por renglón y otra para el descuento, igual que
--          baseBonificacion (src/lib/reembolsos/presentacion.ts), que hace lo mismo en
--          centavos enteros;
--        - «ya registrada» trae el monto de la que ya estaba y su base (de su bitácora):
--          el panel dice «Ya estaba registrada una bonificación de $X».
--        B4-bis T17 (marcado «-- 0048 (T17)»): una nota de más de 500 caracteres da NOTA_LARGA, no
--        CONSTANCIA_REQUERIDA («falta la constancia»), que queda para la de menos de 5.
--        Revisión de B7-ter T1 (D-a): la hora del reclamo no puede ser anterior a la compra
--        (FECHA_ANTERIOR_AL_PEDIDO).
create or replace function public.registrar_bonificacion_pedido(
  p_pedido_id uuid,
  p_supuesto text,
  p_monto numeric,
  p_reclamado_en timestamptz,
  p_nota text,
  p_item_ids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v         public.pedidos;
  b         record;
  v_monto   numeric := round(p_monto, 2);
  v_nota    text := btrim(coalesce(p_nota, ''));
  v_base    numeric;
  v_valor   numeric;
  v_items   uuid[];
  v_id      uuid;
  v_ya      numeric;  -- 0048 (T16)
  v_piezas  jsonb;    -- 0048 (T16)
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_supuesto is null
     or p_supuesto not in ('entrega_tardia', 'cancelacion_tienda', 'paqueteria', 'defecto') then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  if char_length(v_nota) < 5 then
    raise exception 'CONSTANCIA_REQUERIDA';
  end if;
  -- 0048 (T17): de más de 500 dice eso, no «falta la constancia».
  if char_length(v_nota) > 500 then
    raise exception 'NOTA_LARGA';
  end if;
  if p_reclamado_en is null or p_reclamado_en > now() then
    raise exception 'AVISO_FUTURO';
  end if;

  v := public._bloquear_pedido(p_pedido_id);
  if v.id is null then
    raise exception 'PEDIDO_INEXISTENTE';
  end if;
  -- 0048 (revisión de B7-ter T1, D-a): la hora del reclamo no puede ser anterior a la compra.
  if p_reclamado_en < date_trunc('minute', v.creado_en) then
    raise exception 'FECHA_ANTERIOR_AL_PEDIDO';
  end if;

  -- La misma llamada (dos pestañas, un reenvío): la misma bonificación.
  -- 0048 (T16): con el monto y la base de la que ya estaba (la base, de su bitácora).
  select k.id, k.monto_de_pago into v_id, v_ya
    from public.compensaciones k
   where k.pedido_id = v.id and k.causa = 'bonificacion'
     and k.bonificacion_supuesto = p_supuesto and k.reclamado_en = p_reclamado_en
     and k.estado <> 'cancelada';
  if v_id is not null then
    return jsonb_build_object('ok', true, 'ya_registrada', true, 'compensacion_id', v_id,
      'monto', v_ya,  -- 0048 (T16)
      'base', (select a.datos_despues -> 'base' from public.auditoria_pedidos a  -- 0048 (T16)
                where a.tabla = 'pedidos' and a.registro_id = v.id and a.accion = 'BONIFICACION'
                  and a.datos_despues ->> 'compensacion_id' = v_id::text
                order by a.id desc limit 1));
  end if;

  -- T14: R de _bolsa ya trae lo que llegó en un pago sin aprobar (_recibido_sin_registrar);
  -- sumarlo aparte lo contaría dos veces.
  select * into b from public._bolsa(v.id);
  v_base := b.r + b.s;

  if p_item_ids is not null then
    select coalesce(array_agg(distinct u order by u), '{}') into v_items from unnest(p_item_ids) as u;
    if cardinality(v_items) = 0
       or exists (select 1 from unnest(v_items) as u
                   where u is null
                      or not exists (select 1 from public.pedido_items i
                                      where i.id = u and i.pedido_id = v.id)) then
      raise exception 'OPCION_NO_DISPONIBLE';
    end if;
    -- 0048 (T16): cuántas piezas de cada renglón (el id repetido es otra pieza).
    -- 0048 (T18b): topadas en la cantidad del renglón, igual que la base: la bitácora guarda las que contaron.
    select jsonb_object_agg(x.id, x.n order by x.id) into v_piezas
      from (select u as id, least(count(*), i.cantidad)::int as n
              from unnest(p_item_ids) as u
              join public.pedido_items i on i.id = u
             group by u, i.cantidad) x;
    -- 0048 (T16): lo pagado por esas piezas (antes: su precio completo). Existencia: el precio.
    --   Preventa viva o devuelta en una devolución recibida: el precio menos el saldo que falta (sin
    --   liquidar, eso es el anticipo). Preventa cancelada de otro modo (vencida, del proveedor, por
    --   retraso o revocada antes de liquidar; la cancelación pone su saldo en 0): su anticipo.
    --   Por renglón, la parte de las piezas elegidas; después el descuento del pedido prorrateado.
    select sum(round(
             case when not i.es_preventa then i.precio_unitario * i.cantidad
                  when i.cancelado_en is null
                       or exists (select 1 from public.devoluciones d
                                   where d.pedido_id = v.id and d.estado in ('recibida', 'compensada')
                                     and i.id = any (d.pedido_item_ids))
                    then i.precio_unitario * i.cantidad - i.saldo_monto
                  else i.anticipo_monto end
             * least((v_piezas ->> i.id::text)::int, i.cantidad) / i.cantidad, 2))
      into v_valor
      from public.pedido_items i
     where i.id = any (v_items);
    v_valor := round(coalesce(v_valor * (v.subtotal - coalesce(v.descuento, 0)) / nullif(v.subtotal, 0),
                              v_valor), 2);
    v_base := least(v_base, coalesce(v_valor, 0));
  end if;

  if v_monto is null or v_monto <= 0
     or v_monto < round(0.20 * v_base, 2) or v_monto > v_base then
    raise exception 'BONIFICACION_FUERA_DE_RANGO';
  end if;

  insert into public.compensaciones (pedido_id, causa, bonificacion_supuesto, opciones,
                                     monto_de_pago, monto_de_saldo, estado, reclamado_en,
                                     nota, creado_por)
  values (v.id, 'bonificacion', p_supuesto, public._opciones_devolucion(v.id),
          v_monto, 0, 'esperando_eleccion', p_reclamado_en,
          v_nota, auth.uid())
  returning id into v_id;

  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
  values ('pedidos', v.id, 'BONIFICACION', null,
          jsonb_build_object('compensacion_id', v_id, 'supuesto', p_supuesto, 'monto', v_monto,
                             'base', v_base, 'item_ids', to_jsonb(v_items),
                             'piezas', v_piezas,  -- 0048 (T16): cuántas de cada renglón
                             'reclamado_en', p_reclamado_en, 'nota', v_nota));

  perform public._encolar_aviso(v.id, 'compensacion_ofrecida', 'clienta',
    jsonb_build_object('compensacion_id', v_id, 'supuesto', p_supuesto),
    'bonif:' || v_id, now() + interval '7 days');

  return jsonb_build_object('ok', true, 'ya_registrada', false, 'compensacion_id', v_id,
                            'monto', v_monto, 'base', v_base);
end;
$$;
revoke all on function public.registrar_bonificacion_pedido(uuid, text, numeric, timestamptz, text, uuid[])
  from public, anon, authenticated;
grant execute on function public.registrar_bonificacion_pedido(uuid, text, numeric, timestamptz, text, uuid[])
  to authenticated;

-- §5.4 · registrar_bonificacion (0036:7999-8047) se borra: colgaba la bonificación
--        de una compensación abierta (terminaba como saldo, se bloqueaba con
--        credito_emitido y no servía para una entrega tardía). La columna
--        monto_bonificacion se queda (en 0 de aquí en adelante); _credito_de y
--        _aplicar_eleccion no cambian.
drop function if exists public.registrar_bonificacion(uuid, numeric, text);

-- <<< 0048 §5

-- >>> 0048 §9 · Saldo devuelto en los correos de cancelación (C/H9, C/H10)

-- §9.1 · _render_aviso_pedido: copia COMPLETA de la 0036 (0036:8441-8616, la 0039 la renombró
--        de _render_aviso), con los cambios marcados «-- 0048 (T13)»:
--        - «Cancelaste tu compra», «Cancelamos tu pedido» y «Recibimos tu devolución» llevan
--          saldos_devueltos: [{monto, expira_en}], el saldo a favor que volvió y hasta cuándo vale
--          (C/H9; T&C 8.3 y 8.6). Los demás avisos no lo llevan.
--        - «Cancelaste tu compra» y «Cancelamos tu pedido» listan las compensaciones que nacieron
--          con la cancelación, con sus opciones reales, también «en efectivo» (C/H10).
--        Y los marcados «-- 0048 (T15)»: el pedido lleva reactivable (al enviarse: ya incluye la
--        ventana del tardío), y cada compensación el concepto de su pago (pago_concepto) y por qué se
--        cerró (pago_cerrado_motivo: con «envio_extra_vencido» el cargo anterior venció y al pedir otra
--        vez el envío aparte nació uno nuevo, así que el correo no dice «ya no se cobra»).
--        Y el marcado «-- 0048 (T17)»: cada compensación lleva bonificacion_supuesto, para que el
--        recordatorio de los 7 y 21 días de una bonificación (solo trae compensacion_id) diga el motivo.
create or replace function public._render_aviso_pedido(p_aviso public.avisos)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_pe        public.pedidos;
  v_para      text[];
  v_pago_id   uuid := nullif(p_aviso.datos->>'pago_id', '')::uuid;
  v_pago      jsonb;
  v_bancarios jsonb;
  v_preventa  jsonb;
  v_comp_ids  uuid[];
  v_gracia    int := public._plazo('gracia_liquidar_dias')::int;
  v_proveedor jsonb := coalesce(public._config('proveedor'), '{}'::jsonb);
  v_contacto  jsonb := coalesce(public._config('contacto'), '{}'::jsonb);
begin
  if p_aviso.pedido_id is not null then
    select * into v_pe from public.pedidos where id = p_aviso.pedido_id;
  end if;

  -- Destinatarios
  if p_aviso.para = 'tienda' then
    select array_agg(e) into v_para
      from jsonb_array_elements_text(coalesce(public._config('avisos')->'correos_tienda', '[]'::jsonb)) e;
    if coalesce(cardinality(v_para), 0) = 0 then
      -- Red de seguridad de §7: las administradoras activas.
      select array_agg(ua.email order by ua.email) into v_para
        from public.usuarios_admin ua
       where ua.activo and ua.rol = 'administradora' and ua.email is not null;
    end if;
  elsif p_aviso.datos ? 'saldo_id' then
    select array_remove(array[coalesce(cl.email, pe.email)], null) into v_para
      from public.saldos_a_favor s
      join public.clientes cl on cl.id = s.cliente_id
      left join public.pedidos pe on pe.id = s.pedido_origen_id
     where s.id = (p_aviso.datos->>'saldo_id')::uuid;
  elsif p_aviso.tipo = 'correo_corregido' then
    -- 3c: datos = {auditoria_id}; el correo ANTERIOR vive en la bitácora (avisos.datos
    -- no lleva datos personales). Sin fila, sin destinatario: el trabajador lo descarta.
    select array_remove(array[a.datos_antes->>'email'], null) into v_para
      from public.auditoria_pedidos a
     where a.id = nullif(p_aviso.datos->>'auditoria_id', '')::bigint
       and a.accion = 'CORREGIR_CORREO' and a.registro_id = p_aviso.pedido_id;
  else
    v_para := array_remove(array[v_pe.email], null);
  end if;
  v_para := coalesce(v_para, '{}');

  -- Pago: el del aviso o el pendiente más reciente (abierto primero).
  if v_pago_id is null and v_pe.id is not null then
    select pg.id into v_pago_id from public.pagos pg
     where pg.pedido_id = v_pe.id and pg.estado = 'pendiente'
     order by (pg.cerrado_en is null) desc, pg.creado_en desc
     limit 1;
  end if;
  if v_pago_id is not null then
    select jsonb_build_object(
             'concepto', pg.concepto, 'tipo', pg.tipo, 'monto', pg.monto, 'estado', pg.estado,
             'cerrado', pg.cerrado_en is not null,
             -- preventa_llego: el plazo arranca con el correo (§6); marcar_aviso lo fija con este valor.
             'vence_en', coalesce(pg.vence_en,
                           case when p_aviso.tipo = 'preventa_llego'
                                then public._fin_de_dia(now() + make_interval(days => public._plazo('liquidar_dias')::int)) end))
      into v_pago
      from public.pagos pg where pg.id = v_pago_id;
    v_pago := v_pago || jsonb_build_object('gracia_hasta',
                (v_pago->>'vence_en')::timestamptz + make_interval(days => v_gracia));
    if v_pago->>'tipo' = 'transferencia_manual' and v_pago->>'estado' = 'pendiente'
       and not (v_pago->>'cerrado')::boolean then
      v_bancarios := public._config('datos_bancarios');
    end if;
  end if;

  -- Preventa: lo adelantado cuenta los renglones activos y los vencidos por no liquidar.
  -- Un renglón vencido ya tiene saldo_monto = 0 (_vencer_preventa): lo adelantado es su anticipo.
  if v_pe.id is not null and exists (select 1 from public.pedido_items i
                                      where i.pedido_id = v_pe.id and i.es_preventa) then
    select jsonb_build_object(
             'adelantado', coalesce(sum(case when i.cancelado_en is not null then i.anticipo_monto
                                             else i.precio_unitario * i.cantidad - i.saldo_monto end), 0),
             'saldo',      coalesce(sum(i.saldo_monto) filter (where i.cancelado_en is null), 0),
             'minimo',     coalesce(sum(coalesce(i.anticipo_minimo, i.anticipo_monto)), 0))
      into v_preventa
      from public.pedido_items i
     where i.pedido_id = v_pe.id and i.es_preventa
       and (i.cancelado_en is null or i.cancelacion_causa = 'no_liquidado');
    -- Lo que recibiría si cancela hoy: lo pagado por la preventa, más el envío si ya no
    -- queda nada por enviarle (borrador legal §3.6).
    v_preventa := v_preventa || jsonb_build_object('a_devolver',
      (v_preventa->>'adelantado')::numeric
      + case when exists (select 1 from public.pedido_items i
                           where i.pedido_id = v_pe.id and not i.es_preventa and i.cancelado_en is null)
             then 0 else v_pe.envio_costo end);
  end if;

  select array_agg(x::uuid) into v_comp_ids
    from jsonb_array_elements_text(coalesce(p_aviso.datos->'compensacion_ids', '[]'::jsonb)) x;
  if p_aviso.datos ? 'compensacion_id' then
    v_comp_ids := coalesce(v_comp_ids, '{}') || (p_aviso.datos->>'compensacion_id')::uuid;
  end if;
  -- Un solo correo con las dos compensaciones (revocación + envío que no se prestó): _premisa_aviso
  -- suprime la oferta suelta, que nace en la misma transacción (mismo creado_en).
  -- 0048 (T13, C/H10): «Cancelaste tu compra» y «Cancelamos tu pedido» listan TODO lo que nació
  -- con la cancelación (misma transacción, mismo creado_en): el envío que no se prestó, lo pagado
  -- (cancelacion_con_pago, proveedor…) y lo recibido de un pago incompleto (pago_incompleto, T14).
  -- La bonificación va en su propio correo; las propuestas aún no se ofrecen.
  if p_aviso.tipo in ('cancelaste_tu_compra', 'cancelado') then
    v_comp_ids := coalesce(v_comp_ids, '{}') || coalesce((
      select array_agg(c.id order by c.creado_en, c.id) from public.compensaciones c
       where c.pedido_id = p_aviso.pedido_id and c.creado_en = p_aviso.creado_en
         and c.causa <> 'bonificacion'
         and c.estado not in ('cancelada', 'sin_efecto', 'propuesta')), '{}'::uuid[]);
  end if;

  return jsonb_build_object(
    'v', 1,
    'tipo', p_aviso.tipo,
    'para', to_jsonb(v_para),
    'tienda', jsonb_build_object(
       'nombre',   coalesce(v_proveedor->>'nombre_comercial', 'Saskesita'),
       'horario',  public._config('horario_atencion')->>'texto',
       'whatsapp', v_contacto->>'whatsapp',
       'correo',   coalesce(v_proveedor->>'correo', v_contacto->>'email')),
    'proveedor', v_proveedor,
    'datos', p_aviso.datos,
    'pedido', case when v_pe.id is null then null else jsonb_build_object(
       'id', v_pe.id, 'numero', v_pe.numero, 'estado', v_pe.estado, 'metodo_pago', v_pe.metodo_pago,
       'paqueteria', v_pe.paqueteria, 'guia', v_pe.guia_tracking, 'guia_existencia', v_pe.guia_existencia,
       'subtotal', v_pe.subtotal, 'descuento', v_pe.descuento, 'envio', v_pe.envio_costo,
       'total', v_pe.total, 'saldo_aplicado', v_pe.saldo_aplicado, 'creado_en', v_pe.creado_en,
       'motivo_cancelacion', v_pe.motivo_cancelacion, 'cancelado_origen', v_pe.cancelado_origen,
       'punto_entrega', v_pe.direccion_envio->>'punto_entrega',
       'version_terminos', v_pe.version_terminos,
       'terminos_publicado_en', (select tv.publicado_en from public.terminos_versiones tv
                                  where tv.version = v_pe.version_terminos),
       'regla', public._regla_no_liquidada_efectiva(v_pe.id),
       'pena_tope', coalesce(v_pe.pena_tope, 'todo_lo_adelantado'),
       'legado', not coalesce((select tv.incluye_pena_l2 from public.terminos_versiones tv
                                where tv.version = v_pe.version_terminos), false),
       'es_mixto', exists (select 1 from public.pedido_items i where i.pedido_id = v_pe.id and i.es_preventa)
               and exists (select 1 from public.pedido_items i where i.pedido_id = v_pe.id and not i.es_preventa),
       -- 0048 (T15): si un tardío todavía lo reactiva (_pedido_reactivable, §10.8, con la ventana
       -- del tardío): «compensacion_ofrecida» de lo recibido dice lo mismo que «Mi pedido».
       'reactivable', public._pedido_reactivable(v_pe.id, null))
     end,
    'terminos_vigentes', (select jsonb_build_object('version', tv.version, 'publicado_en', tv.publicado_en)
                            from public.terminos_versiones tv order by tv.publicado_en desc limit 1),
    'renglones', coalesce((select jsonb_agg(jsonb_build_object(
         'producto_nombre', i.producto_nombre, 'variante_desc', i.variante_desc, 'cantidad', i.cantidad,
         'precio_unitario', i.precio_unitario, 'es_preventa', i.es_preventa,
         'anticipo_monto', i.anticipo_monto, 'saldo_monto', i.saldo_monto,
         'anticipo_minimo', i.anticipo_minimo, 'detalles_empaque', i.detalles_empaque,
         'llegada_prometida', i.llegada_prometida, 'cancelado_en', i.cancelado_en,
         'cancelacion_causa', i.cancelacion_causa) order by i.es_preventa, i.producto_nombre)
       from public.pedido_items i where i.pedido_id = v_pe.id), '[]'::jsonb),
    'pago', v_pago,
    'datos_bancarios', v_bancarios,
    'preventa', v_preventa,
    'compensaciones', coalesce((select jsonb_agg(jsonb_build_object(
         'causa', c.causa, 'monto_base', c.monto_base, 'monto_de_pago', c.monto_de_pago,
         'monto_de_saldo', c.monto_de_saldo, 'bono_pct', c.bono_pct, 'opciones', to_jsonb(c.opciones),
         'estado', c.estado, 'opcion_elegida', c.opcion_elegida, 'monto_transferir', c.monto_transferir,
         'monto_credito', c.monto_credito, 'referencia', c.referencia,
         'transferir_antes_de', c.transferir_antes_de, 'medio_devolucion', c.medio_devolucion,
         'clabe_ultimos4', cc.clabe_ultimos4, 'motivo_devolucion', c.motivo_devolucion,
         'saldo_expira_en', (select s.expira_en from public.saldos_a_favor s where s.id = c.saldo_id),
         -- 0048 (T15): de qué pago es (lo recibido del envío aparte se nombra así en el correo) y
         -- por qué se cerró (el cargo del envío aparte que venció ya tiene uno nuevo).
         'pago_concepto', (select pg.concepto from public.pagos pg where pg.id = c.pago_id),
         'pago_cerrado_motivo', (select pg.cerrado_motivo from public.pagos pg where pg.id = c.pago_id),
         -- 0048 (T17): el supuesto de una bonificación; el recordatorio de los 7 y 21 días solo
         -- trae compensacion_id y su correo dice el motivo con esto.
         'bonificacion_supuesto', c.bonificacion_supuesto)
         order by c.creado_en, c.causa = 'envio_no_prestado', c.id)
       from public.compensaciones c
       left join public.compensacion_cuentas cc on cc.compensacion_id = c.id
      where c.id = any (v_comp_ids)), '[]'::jsonb),
    'devolucion', (select jsonb_build_object(
         'tipo', d.tipo, 'estado', d.estado, 'avisado_en', d.avisado_en,
         'enviar_antes_de', public._mas_dias_habiles(d.avisado_en,
                              public._plazo('devolucion_envio_dias_habiles')::int),
         'recibida_en', d.recibida_en, 'medio_regreso', d.medio_regreso, 'punto_entrega', d.punto_entrega)
       from public.devoluciones d where d.id = nullif(p_aviso.datos->>'devolucion_id', '')::uuid),
    'saldo', (select jsonb_build_object('monto', s.monto, 'expira_en', s.expira_en)
                from public.saldos_a_favor s where s.id = nullif(p_aviso.datos->>'saldo_id', '')::uuid),
    'tiempos_entrega', public._config('tiempos_entrega'))
    -- 0048 (T13, C/H9): el saldo a favor que se le regresó por este pedido (el que había usado al
    -- comprar; lo repone _reponer_saldo_usado) con su vigencia: null = no caduca. Mismo criterio que
    -- Sr de _bolsa: saldo «otro» del pedido sin compensación detrás (el de «saldo a favor» elegido
    -- ya va en compensaciones). Monto original: lo que se regresó, aunque ya haya usado parte.
    || case when p_aviso.tipo in ('cancelaste_tu_compra', 'cancelado', 'devolucion_recibida') then
         jsonb_build_object('saldos_devueltos', coalesce((select jsonb_agg(jsonb_build_object(
             'monto', coalesce(s.monto_original, s.monto), 'expira_en', s.expira_en)
             order by s.expira_en nulls first, s.creado_en, s.id)
           from public.saldos_a_favor s
          where p_aviso.pedido_id is not null and s.pedido_origen_id = p_aviso.pedido_id
            and s.origen = 'otro'
            and not exists (select 1 from public.compensaciones k where k.saldo_id = s.id)), '[]'::jsonb))
       else '{}'::jsonb end;
end;
$$;
revoke all on function public._render_aviso_pedido(public.avisos) from public, anon, authenticated, service_role;

-- §9.2 · cancelar_preventa_renglones: copia de la 0036 (0036:5829-5847), con los cambios
--        marcados «-- 0048 (T13)». p_motivo era texto libre de 5 letras o más que llegaba tal cual
--        al pedido (motivo_cancelacion) y al correo «Cancelamos tu pedido». Ahora la causa es
--        cerrada (proveedor o retraso, T&C 6.10 y 6.11) y la clienta lee su etiqueta fija
--        (_cancelar_renglones_preventa, §10.4); p_motivo es una nota interna opcional de hasta
--        500 caracteres, que queda en la bitácora (CANCELAR_PREVENTA_PANEL) y en la compensación.
--        Misma firma: la nota conserva el nombre p_motivo para no romper a quien la llama.
create or replace function public.cancelar_preventa_renglones(
  p_pedido_id uuid, p_item_ids uuid[], p_causa text, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nota text := nullif(btrim(coalesce(p_motivo, '')), '');  -- 0048 (T13): nota interna
  v_res  jsonb;                                               -- 0048 (T13)
  v_edo  text;                                                -- 0048 (T13)
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- 0048 (T13): sin el mínimo de 5 letras; la nota es opcional.
  if p_causa is null or p_causa not in ('proveedor', 'retraso') then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  if char_length(coalesce(v_nota, '')) > 500 then raise exception 'NOTA_INTERNA_LARGA'; end if;
  select estado into v_edo from public.pedidos where id = p_pedido_id;
  v_res := public._cancelar_renglones_preventa(p_pedido_id, p_item_ids, p_causa, v_nota);
  -- 0048 (T13): la causa y la nota interna quedan en la bitácora (la nota nunca llega a la clienta).
  if coalesce((v_res->>'ok')::boolean, false) and not coalesce((v_res->>'ya_cancelado')::boolean, false) then
    insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
    values ('pedidos', p_pedido_id, 'CANCELAR_PREVENTA_PANEL',
            jsonb_build_object('estado', v_edo),
            jsonb_build_object('causa', p_causa, 'nota_interna', v_nota,
                               'renglones', (select to_jsonb(array_agg(distinct x order by x))
                                               from unnest(p_item_ids) as x where x is not null),
                               'total', coalesce((v_res->>'total')::boolean, false),
                               'compensacion_id', v_res->'compensacion_id'));
  end if;
  return v_res;
end;
$$;
revoke all on function public.cancelar_preventa_renglones(uuid, uuid[], text, text) from public, anon, authenticated;
grant execute on function public.cancelar_preventa_renglones(uuid, uuid[], text, text) to authenticated;

-- <<< 0048 §9

-- >>> 0048 §11 · Elección a saldo a favor tras un retraso total (B4-bis T16; T&C 10.7)

-- §11.1 · _aplicar_eleccion: copia COMPLETA de la 0046 (0046:806-1018; la 0036 la creó), con el cambio
--         marcado «-- 0048 (T16)»: el bloque del retraso (cancelar los renglones o el pedido entero)
--         corre solo cuando la compensación sigue esperando la primera elección. Un reembolso que ya
--         está «por transferir» se cambia a saldo a favor (T&C 10.7) también si ese retraso canceló el
--         pedido entero; antes volvía a cancelar y exigía preventa_anticipo (OPCION_NO_DISPONIBLE).
create or replace function public._aplicar_eleccion(
  p_comp_id uuid, p_opcion text, p_clabe text, p_titular text, p_banco text,
  p_elegido_por text, p_disponible_desde timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c             public.compensaciones;
  v_cliente     uuid;
  v_saldo       uuid;
  v_credito     numeric;
  v_resta       numeric;
  v_d           numeric;
  v_pago_saldo  uuid;
  v_monto_saldo numeric;
  r             record;
  v_epoch       text := floor(extract(epoch from now()))::bigint::text;
  v_r           jsonb;
  v_medio       text;
  v_caida_total boolean := false;
  b             record;
  v_env         uuid;
  v_sc          boolean := false;  -- 0046: algún tramo del saldo usado no caducaba
  v_exp         date;              -- 0046: la fecha más favorable del saldo usado
  v_hoy         date := (now() at time zone 'America/Mexico_City')::date;  -- 0046
begin
  select * into c from public.compensaciones where id = p_comp_id for update;
  select cliente_id into v_cliente from public.pedidos where id = c.pedido_id;

  -- §9.7 / decisión 12 (verificación cruzada): elegir compensación por retraso cancela esos
  -- renglones como §9.5. Parcial: el núcleo de 3d (convierte la oferta viva, no crea otra).
  -- Total: _cancelar_pedido_interno (sin es_admin; _caida_total lo exigiría desde el servidor).
  -- 0048 (T16; T&C 10.7): solo la PRIMERA elección (esperando_eleccion). Cambiar de reembolso a saldo a
  -- favor (por_transferir) ya no vuelve a cancelar: con el pedido entero ya cancelado exigía
  -- preventa_anticipo y respondía OPCION_NO_DISPONIBLE.
  if c.causa = 'retraso' and p_opcion <> 'esperar'
     and c.estado = 'esperando_eleccion' then  -- 0048 (T16)
    if exists (select 1 from public.pedido_items i
                where i.pedido_id = c.pedido_id and i.cancelado_en is null
                  and not (i.id = any (c.pedido_item_ids))) then
      v_r := public._cancelar_renglones_preventa(c.pedido_id, c.pedido_item_ids, 'retraso',
               'La clienta eligió compensación por el retraso');
      if not coalesce((v_r ->> 'ok')::boolean, false) then
        return v_r;
      end if;
    else
      if (select estado from public.pedidos where id = c.pedido_id) <> 'preventa_anticipo' then
        return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
      end if;
      update public.pedido_items set cancelado_en = now(), cancelacion_causa = 'retraso', saldo_monto = 0
       where id = any (c.pedido_item_ids) and cancelado_en is null;
      perform public._soltar_apartados(c.pedido_item_ids);
      -- R15 (re-revisión de 3b): _cancelar_pedido_interno mide con _bolsa_caida, que deja sin efecto
      -- TODA oferta de retraso viva, también c. Se difiere hasta aplicar la elección (abajo): c sale
      -- de esperando_eleccion y _bolsa ya la cuenta en Kp.
      v_caida_total := true;
    end if;
    select * into c from public.compensaciones where id = p_comp_id;
  end if;

  if p_opcion in ('reembolso', 'efectivo') then
    -- D12 (mapa §3.2): lo cobrado por Mercado Pago vuelve por Mercado Pago aunque llegue una CLABE
    -- (no se guarda); la dueña lo pasa a transferencia al marcarlo, con la CLABE que ya tiene por WhatsApp.
    v_medio := case when p_opcion = 'efectivo' then 'efectivo'
                    when (select public.reembolso_por(p) from public.pedidos p where p.id = c.pedido_id) = 'mercadopago' then 'mercadopago'
                    else 'transferencia' end;
    if v_medio = 'transferencia' then
      insert into public.compensacion_cuentas (compensacion_id, clabe, clabe_ultimos4, titular, banco, purgada_en)
      values (c.id, p_clabe, right(p_clabe, 4), btrim(p_titular), nullif(btrim(coalesce(p_banco, '')), ''), null)
      on conflict (compensacion_id) do update
        set clabe = excluded.clabe, clabe_ultimos4 = excluded.clabe_ultimos4,
            titular = excluded.titular, banco = excluded.banco, purgada_en = null;
    end if;
    -- §9.6: lo pagado con saldo a favor vuelve como saldo a favor, sin bono, en la misma transacción.
    if c.monto_de_saldo > 0 and c.saldo_id is null and v_cliente is not null then
      -- 0046 (D/H03, D4): esa parte vuelve con lo más favorable de lo que se usó.
      select o_sin_caducidad, o_expira_en into v_sc, v_exp
        from public._asignar_saldo_usado(c.pedido_id, c.monto_de_saldo);
      if c.sin_caducidad or v_sc then  -- 0046: también si algún tramo no caducaba
        perform set_config('saskesita.saldo_sin_caducidad', 'on', true);
      end if;
      insert into public.saldos_a_favor (cliente_id, monto, origen, estado, pedido_origen_id, expira_en)
      values (v_cliente, c.monto_de_saldo, 'otro', 'disponible', c.pedido_id, v_exp)  -- 0046: expira_en
      returning id into v_saldo;
      perform set_config('saskesita.saldo_sin_caducidad', 'off', true);
    end if;
    update public.compensaciones
       set estado = 'por_transferir',
           opcion_elegida = p_opcion,
           medio_devolucion = v_medio,
           monto_transferir = c.monto_de_pago + c.monto_bonificacion,
           saldo_id = coalesce(c.saldo_id, v_saldo),
           monto_credito = case when coalesce(c.saldo_id, v_saldo) is not null then c.monto_de_saldo end,
           elegido_en = now(),
           elegido_por = p_elegido_por,
           disponible_desde = p_disponible_desde,
           -- A.5 (COH-14): plazo de la tienda, solo con los días inhábiles fijos.
           transferir_antes_de = public._mas_dias_habiles(greatest(now(), p_disponible_desde),
                                   coalesce(public._plazo('reembolso_dias_habiles'), 5)::int, true),
           actualizado_en = now()
     where id = c.id and estado = c.estado;
    perform public._encolar_aviso(c.pedido_id, 'reembolso_registrado', 'clienta',
      jsonb_build_object('compensacion_id', c.id), 'reembolso_registrado:' || c.id || ':' || v_epoch,
      now() + interval '7 days');
    perform public._encolar_aviso(c.pedido_id, 'tienda_reembolso_por_transferir', 'tienda',
      jsonb_build_object('compensacion_id', c.id), 'tienda_reemb:' || c.id, now() + interval '7 days');

  elsif p_opcion = 'credito' then
    v_credito := public._credito_de(c.id);
    delete from public.compensacion_cuentas where compensacion_id = c.id;
    update public.compensaciones
       set opcion_elegida = 'credito', monto_credito = v_credito, monto_transferir = null,
           medio_devolucion = null, transferir_antes_de = null,
           elegido_en = now(), elegido_por = p_elegido_por, actualizado_en = now()
     where id = c.id;
    if c.saldo_id is not null then
      -- Ya había vuelto la parte pagada con saldo (un reembolso que cambia a saldo a favor):
      -- se completa ese mismo saldo, porque saldo_id es único. Si la clienta ya lo usó
      -- (crear_pedido lo deja 'usado' sin bajar monto) o caducó, solo la diferencia queda
      -- disponible: nunca se revive lo ya gastado (I7).
      update public.saldos_a_favor
         set monto = case when estado = 'disponible' then monto else 0 end
                     + (v_credito - coalesce(c.monto_credito, 0)),
             monto_original = monto_original + (v_credito - coalesce(c.monto_credito, 0)),
             estado = 'disponible',
             -- 0046 (D/H03): lo que se completa no nace vencido. Lo que no caducaba sigue
             -- sin caducar; con diferencia > 0, al menos un año desde hoy.
             expira_en = case when expira_en is null or (v_credito - coalesce(c.monto_credito, 0)) <= 0
                              then expira_en
                              else greatest(expira_en, (v_hoy + interval '1 year')::date) end
       where id = c.saldo_id;
      update public.compensaciones set estado = 'credito_emitido' where id = c.id;
    else
      perform public._emitir_credito(c.id);
    end if;
    if (select estado from public.compensaciones where id = c.id) = 'credito_emitido' then
      perform public._encolar_aviso(c.pedido_id, 'credito_emitido', 'clienta',
        jsonb_build_object('compensacion_id', c.id), 'credito_emitido:' || c.id || ':' || v_epoch,
        now() + interval '7 days');
    end if;

  elsif p_opcion = 'esperar' then
    update public.compensaciones
       set estado = 'sin_efecto', opcion_elegida = 'esperar', elegido_en = now(),
           elegido_por = p_elegido_por, actualizado_en = now()
     where id = c.id;
    delete from public.compensacion_renglones where compensacion_id = c.id;
    -- Decisión 12: quien eligió esperar ya no recibe otra oferta con bono.
    update public.pedido_items
       set espera_elegida_en = now()
     where id = any (c.pedido_item_ids) and espera_elegida_en is null;

  elsif p_opcion = 'abonar_saldo' then
    select id, monto into v_pago_saldo, v_monto_saldo
      from public.pagos
     where pedido_id = c.pedido_id and concepto = 'saldo' and estado = 'pendiente' and cerrado_en is null;
    if v_pago_saldo is not null and exists (select 1 from public.comprobantes
                                             where pago_id = v_pago_saldo and estado_revision = 'en_revision') then
      return jsonb_build_object('ok', false, 'error', 'HAY_COMPROBANTE_EN_REVISION');
    end if;
    -- shortcut: si el abono liquidaría un pago de saldo ya creado, se ofrece reembolso o saldo a favor;
    -- liquidarlo aquí exigiría validar_pago_saldo (panel). Ampliar si la dueña lo pide.
    if v_pago_saldo is not null and v_monto_saldo <= c.monto_de_pago then
      return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
    end if;
    v_resta := c.monto_de_pago;
    for r in select id, saldo_monto
               from public.pedido_items
              where pedido_id = c.pedido_id and es_preventa and cancelado_en is null and saldo_monto > 0
              order by id
              for update
    loop
      v_d := least(v_resta, r.saldo_monto);
      update public.pedido_items
         set anticipo_monto = anticipo_monto + v_d, saldo_monto = saldo_monto - v_d
       where id = r.id;
      v_resta := v_resta - v_d;
      exit when v_resta = 0;
    end loop;
    if v_resta > 0 then
      raise exception 'OPCION_NO_DISPONIBLE';
    end if;
    if v_pago_saldo is not null then
      update public.pagos set monto = monto - c.monto_de_pago where id = v_pago_saldo;
    end if;
    -- El dinero ya es parte del anticipo: deja de ser una devolución pendiente (sale de Kp).
    update public.compensaciones
       set estado = 'sin_efecto', opcion_elegida = 'abonar_saldo', elegido_en = now(),
           elegido_por = p_elegido_por, actualizado_en = now()
     where id = c.id;
    delete from public.compensacion_renglones where compensacion_id = c.id;
  end if;

  if v_caida_total then
    perform public._cancelar_pedido_interno(c.pedido_id, 'retraso',
              'La clienta eligió compensación por el retraso');
    -- fase 5: repartir_fila
    -- §9.5: en la caída total el envío no prestado se devuelve siempre (lo que quede de Bp,
    -- ya sin la oferta elegida).
    select * into b from public._bolsa(c.pedido_id);
    if b.bp > 0 then
      v_env := public._crear_compensacion(c.pedido_id, 'envio_no_prestado', array['reembolso', 'credito'],
                 b.bp, 0, null, null, 'esperando_eleccion',
                 'Envío no prestado: la preventa no llegó a tiempo');
      perform public._encolar_aviso(c.pedido_id, 'compensacion_ofrecida', 'clienta',
                jsonb_build_object('compensacion_id', v_env), 'comp_of:' || v_env, now() + interval '7 days');
    end if;
  end if;

  return jsonb_build_object('ok', true, 'compensacion_id', c.id,
    'estado', (select estado from public.compensaciones where id = c.id));
end;
$$;
revoke all on function public._aplicar_eleccion(uuid, text, text, text, text, text, timestamptz)
  from public, anon, authenticated, service_role;

-- <<< 0048 §11

-- >>> 0048 §12 · «Mi pedido» dice de cuánto sería el saldo a favor (B4-bis T17; T&C 10.7)

-- §12.1 · _mi_pedido_compensaciones: copia COMPLETA de la 0036 (0036:8128-8158; la de 0036:4216 es el
--         stub de 3c), con el cambio marcado «-- 0048 (T17)»: cada compensación lleva credito, el
--         saldo a favor que recibiría si lo elige (o el que ya se emitió): lo mismo que
--         solicitar_codigo_confirmacion responde para «credito» (0036:7605-7609: monto_credito solo ya
--         emitido o pendiente de cuenta; si no, _credito_de, con el 10 % extra si lo lleva). Por
--         transferir con una parte pagada con saldo, monto_credito es solo esa parte, que ya volvió al
--         saldo; el cambio deja _credito_de. La tarjeta «¿Prefieres saldo a favor?» lo dice antes de
--         cambiar, por enlace y con sesión (con sesión no se pide código y antes no había de dónde sacarlo).
-- requiere_codigo: por enlace, elegir cualquier opción salvo «esperar» pide código; con sesión,
-- solo el reembolso (regla fija de §9.6 que la pantalla ya conoce). Reclamar un saldo a favor
-- pendiente de cuenta pide siempre sesión y código.
create or replace function public._mi_pedido_compensaciones(p_pedido_id uuid, p_por_sesion boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id,
           'causa', c.causa,
           'monto_de_pago', c.monto_de_pago,
           'monto_de_saldo', c.monto_de_saldo,
           'bono_pct', coalesce(c.bono_pct, 0),
           'opciones', to_jsonb(c.opciones),
           'estado', c.estado,
           'requiere_codigo', case
                                when c.estado = 'credito_pendiente_cuenta' then true
                                when c.estado in ('esperando_eleccion', 'por_transferir')
                                  then not coalesce(p_por_sesion, false)
                                else false
                              end,
           'requiere_sesion', c.estado = 'credito_pendiente_cuenta',
           'sin_caducidad', c.sin_caducidad,
           -- D12: cómo llega el reembolso; con 'mercadopago' la pantalla no pide CLABE (3g).
           'reembolso_por', (select public.reembolso_por(p) from public.pedidos p where p.id = c.pedido_id),
           -- 0048 (T17): de cuánto sería el saldo a favor (el mismo monto que pide el código).
           'credito', case when c.estado in ('credito_emitido', 'credito_pendiente_cuenta')
                             then coalesce(c.monto_credito, public._credito_de(c.id))
                           else public._credito_de(c.id) end)
           order by c.creado_en, c.id), '[]'::jsonb)
    from public.compensaciones c
   where c.pedido_id = p_pedido_id
     and c.estado not in ('propuesta', 'cancelada', 'sin_efecto');
$$;
revoke all on function public._mi_pedido_compensaciones(uuid, boolean) from public, anon, authenticated, service_role;

-- <<< 0048 §12

-- >>> 0048 §13 · Reponer la pieza de una reclamación (B4-bis T18; T&C 7.3, Política 5.1 y la Ayuda)
-- T&C 7.3: «tú eliges: reposición de la pieza, si la hay, o reembolso por transferencia, además de
-- la bonificación de la cláusula 9.4». La Ayuda: «eliges cambio o reembolso […] Los envíos de ese
-- cambio los pagamos nosotros». El reembolso ya tenía camino (registrar_compensacion_manual, §10.9);
-- la reposición no. reponer_pieza (§13.2) registra que la tienda manda otra pieza por una
-- reclamación (defecto, faltante, pieza distinta o paquete perdido): saca la pieza del inventario con
-- un movimiento ligado al pedido (ajuste, nota «reposicion_pieza»; cancelar_pedido y el regreso del
-- paquete no lo cuentan como venta), deja la reclamación «repuesta» y avisa a la clienta («Te
-- enviamos otra pieza», con la guía si ya la hay; la guía se agrega después con la misma función).
-- No mueve dinero: la bonificación de la 9.4 sigue su propio camino (registrar_bonificacion_pedido)
-- y el envío lo paga la tienda. Un paquete perdido con reposición no se cancela (D10). Ya repuesta,
-- la reclamación no se compensa ni se rechaza (§10.9 y rechazar_devolucion, §4.4): es una u otra.

-- §13.1 · Lo que se repuso: cuándo, qué piezas (renglón, variante y cuántas) y la guía de la pieza
--         nueva con su paquetería. Las escribe solo reponer_pieza; la bitácora (trg_audit_devoluciones)
--         guarda el cambio.
alter table public.devoluciones add column if not exists repuesta_en timestamptz;
alter table public.devoluciones add column if not exists reposicion_piezas jsonb;
alter table public.devoluciones add column if not exists reposicion_guia text
  check (char_length(reposicion_guia) between 3 and 60);
alter table public.devoluciones add column if not exists reposicion_paqueteria public.paqueteria;
-- El estado «repuesta» (nombre real confirmado con \d public.devoluciones, 0036:299).
alter table public.devoluciones drop constraint if exists devoluciones_estado_check;
alter table public.devoluciones add constraint devoluciones_estado_check
  check (estado in ('solicitada', 'recibida', 'compensada', 'rechazada', 'repuesta'));
-- Repuesta = con fecha y piezas; la guía y la paquetería, solo de una reposición; nunca una revocación.
alter table public.devoluciones drop constraint if exists chk_devoluciones_reposicion;
alter table public.devoluciones add constraint chk_devoluciones_reposicion
  check ((estado = 'repuesta') = (repuesta_en is not null)
         and (repuesta_en is null) = (reposicion_piezas is null)
         and (repuesta_en is not null or (reposicion_guia is null and reposicion_paqueteria is null))
         and (repuesta_en is null or tipo <> 'revocacion'));

-- §13.2 · reponer_pieza (nueva). p_piezas = [{item_id, cantidad}]: renglones vivos del pedido y de
--         la reclamación (si la reclamación nombra piezas), sin repetir y de 1 a las que compró. Cada
--         una saca del inventario su variante (la misma del renglón) sin tocar lo apartado para otras
--         clientas; si alguna no alcanza, STOCK_INSUFICIENTE y nada cambia (el panel dice «no hay pieza
--         para reponer: ofrece el reembolso»). Ya repuesta: no vuelve a sacar nada (idempotente) y, si
--         trae guía y aún no tenía, la agrega y avisa con ella. Roles: los del envío (§2.4).
create or replace function public.reponer_pieza(
  p_devolucion_id uuid, p_piezas jsonb default null, p_guia text default null, p_paqueteria text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v        public.pedidos;
  d        public.devoluciones;
  v_pid    uuid;
  v_guia   text := nullif(btrim(coalesce(p_guia, '')), '');
  v_paq    public.paqueteria;
  v_espera boolean;
  v_admin  uuid;
  v_piezas jsonb;
  v_n      int;
  v_malas  int;
  r        record;
begin
  if not public.es_personal('{administradora,auxiliar,almacen}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if v_guia is not null and char_length(v_guia) not between 3 and 60 then
    raise exception 'GUIA_INVALIDA';
  end if;
  begin
    v_paq := nullif(btrim(coalesce(p_paqueteria, '')), '')::public.paqueteria;
  exception when invalid_text_representation then
    raise exception 'PAQUETERIA_INVALIDA';
  end;

  select pedido_id into v_pid from public.devoluciones where id = p_devolucion_id;
  if not found then
    raise exception 'REPOSICION_NO_APLICA';
  end if;
  v := public._bloquear_pedido(v_pid);
  select * into d from public.devoluciones where id = p_devolucion_id for update;

  -- Ya repuesta: idempotente; solo agrega la guía que faltaba (y avisa con ella).
  if d.estado = 'repuesta' then
    if v_guia is not null and d.reposicion_guia is null then
      update public.devoluciones
         set reposicion_guia = v_guia,
             reposicion_paqueteria = coalesce(v_paq, d.reposicion_paqueteria)
       where id = d.id;
      perform public._encolar_aviso(v.id, 'reposicion_enviada', 'clienta',
        jsonb_strip_nulls(jsonb_build_object(
          'devolucion_id', d.id,
          'piezas', (select jsonb_agg(jsonb_build_object(
                              'producto_nombre', i.producto_nombre, 'variante_desc', i.variante_desc,
                              'cantidad', (x->>'cantidad')::int) order by i.producto_nombre, i.id)
                       from jsonb_array_elements(d.reposicion_piezas) x
                       join public.pedido_items i on i.id = (x->>'item_id')::uuid),
          'guia', v_guia,
          'paqueteria', coalesce(v_paq, d.reposicion_paqueteria),
          'solo_guia', true)),
        'reposicion:' || d.id || ':guia', now() + interval '7 days');
      return jsonb_build_object('ok', true, 'ya_repuesta', true, 'guia_agregada', true);
    end if;
    return jsonb_build_object('ok', true, 'ya_repuesta', true, 'guia_agregada', false);
  end if;

  -- Solo una reclamación abierta (no una revocación: esa se devuelve y se reembolsa, 8.1) de un
  -- pedido que salió y sigue vivo (o lo de existencia de un mixto que espera la preventa, §4.5).
  v_espera := v.existencia_enviada_en is not null
              and v.estado in ('preventa_anticipo', 'por_validar', 'pagado', 'en_preparacion');
  if d.tipo = 'revocacion' or d.estado not in ('solicitada', 'recibida')
     or not (v.estado in ('enviado', 'en_reparto', 'entregado') or v_espera) then
    raise exception 'REPOSICION_NO_APLICA';
  end if;

  -- Las piezas: renglones vivos del pedido con su variante, de la reclamación, sin repetir.
  begin
    select jsonb_agg(jsonb_build_object('item_id', x.item_id, 'variante_id', i.variante_id,
                                        'cantidad', x.cantidad) order by x.item_id),
           count(*),
           count(*) filter (where i.id is null or i.cancelado_en is not null or i.variante_id is null
                                  or x.cantidad is null or x.cantidad < 1 or x.cantidad > i.cantidad
                                  or (d.pedido_item_ids is not null and not (x.item_id = any (d.pedido_item_ids)))
                                  or (v_espera and i.es_preventa))
      into v_piezas, v_n, v_malas
      from jsonb_to_recordset(p_piezas) as x(item_id uuid, cantidad int)
      left join public.pedido_items i on i.id = x.item_id and i.pedido_id = v.id;
  exception when others then
    raise exception 'PIEZAS_REPOSICION_INVALIDAS';
  end;
  if coalesce(v_n, 0) = 0 or v_malas > 0
     or (select count(distinct e->>'item_id') from jsonb_array_elements(v_piezas) e) <> v_n then
    raise exception 'PIEZAS_REPOSICION_INVALIDAS';
  end if;

  select ua.id into v_admin
    from public.usuarios_admin ua
   where ua.auth_user_id = (select auth.uid())
   limit 1;
  -- Por variante, en orden (sin abrazos mortales): lo disponible es lo que no está apartado.
  for r in
    select (e->>'variante_id')::uuid as variante_id, sum((e->>'cantidad')::int)::int as cantidad
      from jsonb_array_elements(v_piezas) e
     group by 1
     order by 1
  loop
    perform 1 from public.inventario i
      where i.variante_id = r.variante_id and i.stock_actual - i.stock_reservado >= r.cantidad
      for update;
    if not found then
      raise exception 'STOCK_INSUFICIENTE';
    end if;
    update public.inventario
       set stock_actual = stock_actual - r.cantidad, actualizado_en = now()
     where variante_id = r.variante_id;
    insert into public.movimientos_inventario (variante_id, delta, motivo, usuario_admin_id, pedido_id, nota)
    values (r.variante_id, -r.cantidad, 'ajuste', v_admin, v.id, 'reposicion_pieza');
  end loop;

  update public.devoluciones
     set estado = 'repuesta',
         repuesta_en = now(),
         reposicion_piezas = v_piezas,
         reposicion_guia = v_guia,
         reposicion_paqueteria = v_paq
   where id = d.id;
  perform public._encolar_aviso(v.id, 'reposicion_enviada', 'clienta',
    jsonb_strip_nulls(jsonb_build_object(
      'devolucion_id', d.id,
      'piezas', (select jsonb_agg(jsonb_build_object(
                          'producto_nombre', i.producto_nombre, 'variante_desc', i.variante_desc,
                          'cantidad', (x->>'cantidad')::int) order by i.producto_nombre, i.id)
                   from jsonb_array_elements(v_piezas) x
                   join public.pedido_items i on i.id = (x->>'item_id')::uuid),
      'guia', v_guia,
      'paqueteria', v_paq)),
    'reposicion:' || d.id, now() + interval '7 days');
  return jsonb_build_object('ok', true, 'ya_repuesta', false, 'guia_agregada', false);
end;
$$;
revoke all on function public.reponer_pieza(uuid, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.reponer_pieza(uuid, jsonb, text, text) to authenticated;

-- <<< 0048 §13

-- >>> 0048 §14 · B7-ter T1: lo que el panel y el encendido cuentan (R1)

-- §14.1 · anunciar_enlaces_pedidos_abiertos: copia COMPLETA de la 0036 (0036:4478-4515; ninguna de
--         0037–0047 la redefine), con el cambio marcado «-- 0048 (B7-ter T1, 6)». Mismos permisos (solo
--         el servidor). El número que devuelve es exactamente lo que encoló: antes miraba si la clave
--         existía y llamaba a _encolar_aviso, que devuelve el id existente si la clave ya estaba; si
--         otra transacción (un _aviso_seguridad con la misma clave en ese segundo) confirmaba entre las
--         dos cosas, la contaba como suya. Ahora inserta él mismo con «on conflict do nothing» y cuenta
--         las filas que insertó (get diagnostics). Con la tienda encendida (la guarda de arriba) el
--         aviso nace vivo, como con _encolar_aviso. Los pedidos se leen «for key share»: la llave
--         foránea de avisos se revisa al final de la sentencia y, si otra transacción borraba un
--         pedido mientras tanto (solo la limpieza de pedidos de prueba lo hace), fallaba el anuncio
--         entero; así espera a ese borrado y se salta el pedido que ya no está.
-- Después del encendido (3k, Paso 6): un enlace_pedido por pedido abierto creado
-- desde p_desde. La clave usa el epoch de p_desde, así que repetirlo no duplica;
-- devuelve solo los nuevos.
create or replace function public.anunciar_enlaces_pedidos_abiertos(p_desde timestamptz)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n int := 0;
begin
  perform public._solo_servidor();
  -- Apagada, el aviso nacería descartado y su clave bloquearía el anuncio real.
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    raise exception 'PEDIDO_CONFIABLE_INACTIVO';
  end if;
  -- 0048 (B7-ter T1, 6): una sola inserción; cuenta lo que de verdad insertó (era un ciclo que
  -- contaba antes de llamar a _encolar_aviso).
  insert into public.avisos (pedido_id, tipo, para, datos, clave_idem, caduca_en, enviar_desde)
  select pe.id, 'enlace_pedido', 'clienta', '{}'::jsonb,
         'seg:' || pe.id || ':enlace_pedido:' || floor(extract(epoch from p_desde))::bigint,
         now() + interval '24 hours', now()
    from public.pedidos pe
   where pe.creado_en >= p_desde
     and pe.eliminado_en is null
     and pe.estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo', 'pagado',
                       'en_preparacion', 'enviado', 'en_reparto')
   order by pe.creado_en
     for key share of pe
  on conflict (clave_idem) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.anunciar_enlaces_pedidos_abiertos(timestamptz) from public, anon, authenticated;
grant execute on function public.anunciar_enlaces_pedidos_abiertos(timestamptz) to service_role;

-- §14.2 · marcar_devolucion_enviada: copia COMPLETA de la 0036 (0036:6978-7014; ninguna de 0037–0047 la
--         redefine), con el cambio marcado «-- 0048 (B7-ter T1, D-a)». Mismos permisos. «La mandó el…»
--         no puede ser anterior a la compra (al minuto: el panel captura minutos); sin otro límite más
--         fino (ni la entrega ni la solicitud): la dueña puede registrar tarde lo que pasó antes.
-- [P] La clienta entregó la pieza a la paquetería (guía de regreso opcional).
create or replace function public.marcar_devolucion_enviada(p_devolucion_id uuid, p_guia text, p_enviado_en timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pid uuid;
  d     public.devoluciones;
  v_compra timestamptz;  -- 0048 (B7-ter T1, D-a)
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_enviado_en is not null and p_enviado_en > now() then
    return jsonb_build_object('ok', false, 'error', 'AVISO_FUTURO');
  end if;
  select pedido_id into v_pid from public.devoluciones where id = p_devolucion_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'DEVOLUCION_NO_RECIBIBLE');
  end if;
  perform public._bloquear_pedido(v_pid);
  select * into d from public.devoluciones where id = p_devolucion_id for update;
  if d.estado <> 'solicitada' then
    return jsonb_build_object('ok', false, 'error', 'DEVOLUCION_NO_RECIBIBLE');
  end if;
  -- 0048 (B7-ter T1, D-a): no antes de la compra.
  select creado_en into v_compra from public.pedidos where id = v_pid;
  if p_enviado_en is not null and p_enviado_en < date_trunc('minute', v_compra) then
    return jsonb_build_object('ok', false, 'error', 'FECHA_ANTERIOR_AL_PEDIDO');
  end if;

  update public.devoluciones
     set enviado_en = coalesce(p_enviado_en, now()),
         guia_regreso = nullif(btrim(coalesce(p_guia, '')), ''),
         medio_regreso = 'paqueteria'
   where id = d.id;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.marcar_devolucion_enviada(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.marcar_devolucion_enviada(uuid, text, timestamptz) to authenticated;

-- §14.3 · marcar_compensacion_transferida: copia COMPLETA de la 0036 (0036:7813-7894; ninguna de
--         0037–0047 la redefine), con el cambio marcado «-- 0048 (B7-ter T1, D-a)». Mismos permisos.
--         «Se entregó el…» (efectivo) no puede ser anterior a la compra, como en §14.2.
-- [P] La dueña transfirió fuera del sitio (o entregó el efectivo en un punto de Acapulco).
create or replace function public.marcar_compensacion_transferida(
  p_id uuid, p_referencia text, p_ruta text, p_medio text default 'transferencia',
  p_entregado_en timestamptz default null, p_punto_entrega text default null, p_nota text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pid   uuid;
  c       public.compensaciones;
  v_medio text := coalesce(p_medio, 'transferencia');
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  select pedido_id into v_pid from public.compensaciones where id = p_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
  end if;

  perform public._bloquear_pedido(v_pid);
  select * into c from public.compensaciones where id = p_id for update;
  if c.estado = 'transferido' then
    return jsonb_build_object('ok', true, 'ya_transferida', true);
  end if;
  -- D12: el panel propone el medio guardado; entre transferencia y Mercado Pago puede cambiarlo
  -- (p. ej., si Mercado Pago ya no deja devolver), pero el efectivo solo se marca como efectivo.
  if c.estado <> 'por_transferir'
     or v_medio not in ('transferencia', 'efectivo', 'mercadopago')
     or (v_medio = 'efectivo') <> (coalesce(c.medio_devolucion, 'transferencia') = 'efectivo') then
    return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
  end if;
  if c.disponible_desde is not null and now() < c.disponible_desde then
    return jsonb_build_object('ok', false, 'error', 'DISPONIBLE_DESDE_FUTURO');
  end if;

  if v_medio in ('transferencia', 'mercadopago') then  -- en Mercado Pago, la referencia es el folio del pago
    if char_length(btrim(coalesce(p_referencia, ''))) < 4 then
      return jsonb_build_object('ok', false, 'error', 'CONSTANCIA_REQUERIDA');
    end if;
    if p_ruta is not null and (
         p_ruta !~ ('^' || c.id::text || '/[0-9a-f-]{36}[.](png|jpg|jpeg|webp|pdf)$')
         or not exists (select 1 from storage.objects o where o.bucket_id = 'reembolsos' and o.name = p_ruta)) then
      return jsonb_build_object('ok', false, 'error', 'RUTA_INVALIDA');
    end if;
  else
    if p_entregado_en is null or p_entregado_en > now() then
      return jsonb_build_object('ok', false, 'error', 'AVISO_FUTURO');
    end if;
    -- 0048 (B7-ter T1, D-a): no antes de la compra.
    if p_entregado_en < (select date_trunc('minute', pe.creado_en) from public.pedidos pe where pe.id = v_pid) then
      return jsonb_build_object('ok', false, 'error', 'FECHA_ANTERIOR_AL_PEDIDO');
    end if;
    if p_punto_entrega is null or p_punto_entrega not in (
         'Walmart Las Palmas Diamante (Colosio)', 'Zócalo de Acapulco', 'Galerías Acapulco', 'Galerías Diana') then
      return jsonb_build_object('ok', false, 'error', 'PUNTO_INVALIDO');
    end if;
    if char_length(btrim(coalesce(p_nota, ''))) < 5 then
      return jsonb_build_object('ok', false, 'error', 'CONSTANCIA_REQUERIDA');
    end if;
  end if;

  update public.compensaciones
     set estado = 'transferido',
         medio_devolucion = v_medio,
         transferido_en = case when v_medio = 'efectivo' then p_entregado_en else now() end,
         transferido_por = auth.uid(),
         referencia = nullif(btrim(coalesce(p_referencia, '')), ''),
         ruta_comprobante_transferencia = p_ruta,
         entregado_efectivo_en = case when v_medio = 'efectivo' then p_entregado_en end,
         punto_entrega = case when v_medio = 'efectivo' then p_punto_entrega end,
         nota = concat_ws(' · ', nota, nullif(btrim(coalesce(p_nota, '')), '')),
         actualizado_en = now()
   where id = c.id and estado = 'por_transferir';
  perform public._encolar_aviso(c.pedido_id, 'reembolso_transferido', 'clienta',
    jsonb_build_object('compensacion_id', c.id),
    'reembolso_transferido:' || c.id || ':' || floor(extract(epoch from now()))::bigint, now() + interval '7 days');
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.marcar_compensacion_transferida(uuid, text, text, text, timestamptz, text, text)
  from public, anon, authenticated;
grant execute on function public.marcar_compensacion_transferida(uuid, text, text, text, timestamptz, text, text)
  to authenticated;

-- §14.4 · _pedidos_escritura_directa: copia COMPLETA de la 0037 (0037:53-84; ninguna de 0038–0047 la
--         redefine), con el cambio marcado «-- 0048 (B7-ter T3)». Mismos permisos (ninguno). La base
--         revisaba solo el paso de estado: «pagado» → «En preparación» o «Enviado» pasaba aunque una pieza
--         de preventa tuviera saldo por liquidar. Ningún camino deja así un pedido (liquidar pone el saldo
--         en 0) y la acción del panel ya lo revisa (acciones-envios.ts); esto es la defensa de la base,
--         con la misma condición. Sigue SECURITY INVOKER: la administradora y la auxiliar, las únicas que
--         cambian pedidos (0045 §1d), leen pedido_items. Lo de existencia de un mixto sale por RPC
--         (enviar_lo_de_existencia), que corre como postgres y no pasa por aquí.
create or replace function public._pedidos_escritura_directa()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_paso   text;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if (to_jsonb(new) - array['estado','paqueteria','guia_tracking'])
     is distinct from (to_jsonb(old) - array['estado','paqueteria','guia_tracking']) then
    raise exception 'TRANSICION_SOLO_POR_RPC';
  end if;
  if new.estado is distinct from old.estado then
    v_paso := old.estado::text || '>' || new.estado::text;
    if v_paso = any (array['pagado>en_preparacion', 'pagado>enviado', 'en_preparacion>enviado',
                           'enviado>en_reparto', 'enviado>entregado', 'en_reparto>entregado']) then
      -- 0048 (B7-ter T3): preparar o enviar con saldo de preventa por liquidar, no.
      if new.estado in ('en_preparacion', 'enviado')
         and exists (select 1 from public.pedido_items i
                      where i.pedido_id = new.id and i.es_preventa and i.saldo_monto > 0) then
        raise exception 'SALDO_PREVENTA_PENDIENTE';
      end if;
      return new;
    end if;
    if new.metodo_pago = 'contra_entrega'
       and v_paso = any (array['pagado>entregado', 'en_preparacion>entregado']) then
      return new;
    end if;
    raise exception 'TRANSICION_SOLO_POR_RPC';
  end if;
  return new;
end;
$$;
revoke all on function public._pedidos_escritura_directa() from public, anon, authenticated, service_role;

-- <<< 0048 §14

notify pgrst, 'reload schema';
commit;
