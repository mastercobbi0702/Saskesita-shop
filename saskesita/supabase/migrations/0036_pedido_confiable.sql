-- =============================================================================
-- 0036_pedido_confiable.sql · Fase 3 «Pedido confiable» · EXPAND
--
-- Spec: docs/superpowers/specs/2026-11-27-pedido-confiable-design.md §2.1 (su
-- Anexo A prevalece); contrato: docs/superpowers/plans/2026-11-28-fase3-mapa.md.
--
-- Compatible con la tienda web actual (spec §11, «Ventana 0036 + tienda web
-- vieja»). Re-ejecutable: add column if not exists, create … if not exists,
-- drop … if exists antes de cada política, trigger y constraint, y create or
-- replace. Sin cambios a tipos enum. Antes de cada índice único o CHECK que lee datos que
-- ya existían, una guarda cuenta las filas que lo violan y aborta con la lista:
-- nunca corrige a ciegas.
--
-- Cada subplan escribe SOLO entre sus marcadores (mapa §4.1). En producción lo
-- pega la usuaria en el SQL Editor siguiendo el runbook de 3k; el SELECT del
-- final es el informe y se copia al runbook.
-- =============================================================================
begin;
set local lock_timeout = '5s';

-- >>> 0036 §0 guardas (3a)
-- Cuenta las filas que violan una regla nueva y aborta con la lista. La
-- consulta debe devolver UNA columna (el identificador de la fila).
create or replace function pg_temp._guarda_0036(p_nombre text, p_consulta text)
returns void
language plpgsql
as $$
declare
  v_n     bigint;
  v_lista text;
begin
  execute format(
    'select count(*), left(string_agg(q.x::text, '', ''), 1000) from (%s) as q(x)', p_consulta)
    into v_n, v_lista;
  if v_n > 0 then
    raise exception 'GUARDA_0036 %: % fila(s) violan la regla nueva. Corrígelas a mano, con la dueña, antes de aplicar: %',
      p_nombre, v_n, v_lista;
  end if;
end;
$$;

do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'pedidos'
                    and column_name = 'credito_devuelto') then
    raise exception 'GUARDA_0036 0034: falta pedidos.credito_devuelto; aplica 0034 antes que 0036';
  end if;
  -- 0035 trae el plazo de 48 h. Después de la primera aplicación la redefine 3b,
  -- así que solo se mira mientras no exista la tabla compensaciones.
  if to_regclass('public.compensaciones') is null
     and pg_get_functiondef('public.liberar_reservas_vencidas()'::regprocedure) not like '%48 hours%' then
    raise exception 'GUARDA_0036 0035: liberar_reservas_vencidas no es la de 0035; aplica 0035 antes que 0036';
  end if;
end $$;
-- <<< 0036 §0





-- >>> 0036 §A esquema y helpers (3a)

-- ── A1 · funciones base (Tarea 2) ───────────────────────────────────────────

-- Número del archivo expand. La tienda web nueva no crea pedidos si es menor.
create or replace function public.version_esquema()
returns int
language sql
immutable
security definer
set search_path = ''
as $$ select 36 $$;
revoke all on function public.version_esquema() from public;
grant execute on function public.version_esquema() to anon, authenticated, service_role;

-- [S] Por PostgREST solo pasa service_role. El SQL Editor y pg_cron entran con
-- session_user = postgres, así que también pasan (spec §3.1).
create or replace function public._solo_servidor()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if session_user = 'authenticator' and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'SOLO_SERVIDOR';
  end if;
end;
$$;
revoke all on function public._solo_servidor() from public, anon, authenticated, service_role;

-- es_admin() (0034) y el rol activo está en la lista. Lo usan políticas.
create or replace function public.es_personal(p_roles public.rol_admin[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.es_admin() and exists (
    select 1 from public.usuarios_admin ua
     where ua.auth_user_id = (select auth.uid()) and ua.activo and ua.rol = any (p_roles));
$$;
revoke all on function public.es_personal(public.rol_admin[]) from public, anon;
grant execute on function public.es_personal(public.rol_admin[]) to authenticated;

create or replace function public._config(p_clave text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$ select c.valor from public.configuracion c where c.clave = p_clave $$;
revoke all on function public._config(text) from public, anon, authenticated, service_role;

create or replace function public._plazo(p_clave text)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$ select (public._config('plazos') ->> p_clave)::numeric $$;
revoke all on function public._plazo(text) from public, anon, authenticated, service_role;

-- ── A2 · columnas nuevas (Tarea 2) ──────────────────────────────────────────

-- pedidos (§2.1, A.1.1, A.2, A.3)
alter table public.pedidos
  add column if not exists cancelado_origen text
    check (cancelado_origen in ('panel','plazo','preventa_vencida','proveedor','retraso',
                                'sistema','sistema_anterior','clienta')),
  add column if not exists regla_no_liquidada text check (regla_no_liquidada in ('retener','saldo_a_favor')),
  add column if not exists pena_tope text check (pena_tope in ('todo_lo_adelantado','anticipo_minimo')),
  add column if not exists acepto_pena_preventa_en timestamptz,
  add column if not exists acepto_terminos_en timestamptz,
  add column if not exists version_terminos text,
  add column if not exists entregado_en timestamptz,
  add column if not exists existencia_lista_envio_en timestamptz,
  add column if not exists existencia_enviada_en timestamptz,
  add column if not exists guia_existencia text;

-- pagos (§1.2, A.1.1, A.5 COH-27)
alter table public.pagos
  add column if not exists vence_en timestamptz,
  add column if not exists recordatorio_en timestamptz,
  add column if not exists monto_recibido numeric(10,2),
  add column if not exists cerrado_en timestamptz,
  add column if not exists cerrado_motivo text
    check (cerrado_motivo in ('mixto_vencido','envio_extra_vencido','preventa_vencida','sistema')),
  add column if not exists fecha_transferencia date;

-- comprobantes (§1.3, §2.1). origen nace 'legado' para que las filas que ya
-- existen queden así SIN UPDATE; enseguida el default pasa a 'cuenta'.
alter table public.comprobantes
  add column if not exists estado_revision text not null default 'en_revision'
    check (estado_revision in ('en_revision','aceptado','rechazado','sustituido','archivado')),
  add column if not exists motivo_rechazo text,
  add column if not exists revisado_por uuid,
  add column if not exists revisado_en timestamptz,
  add column if not exists ronda smallint not null default 1,
  add column if not exists origen text not null default 'legado'
    check (origen in ('cuenta','enlace','panel','legado')),
  add column if not exists acceso_id uuid,
  add column if not exists subido_por uuid,
  add column if not exists mime text,
  add column if not exists tamano_bytes int check (tamano_bytes between 1 and 5242880),
  add column if not exists sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  add column if not exists nota text,
  add column if not exists tipo_rechazo text check (tipo_rechazo in ('otro','monto_incompleto')),
  add column if not exists faltante numeric(10,2) check (faltante > 0);
alter table public.comprobantes alter column origen set default 'cuenta';
alter table public.comprobantes alter column archivo_url drop not null;

-- pedido_items (§1.4, §2.1; H2: no hay reservado_llegada, solo piezas_apartadas)
alter table public.pedido_items
  add column if not exists llegada_prometida date,
  add column if not exists llegada_registrada_en timestamptz,
  add column if not exists cancelado_en timestamptz,
  add column if not exists retraso_ofrecido_en timestamptz,
  add column if not exists espera_elegida_en timestamptz,
  add column if not exists piezas_apartadas smallint not null default 0,
  add column if not exists cancelacion_causa text
    check (cancelacion_causa in ('proveedor','retraso','no_liquidado','revocacion')),
  add column if not exists anticipo_minimo numeric(10,2),
  add column if not exists detalles_empaque text;

-- productos (§2.1, A.5). El CHECK de pais_origen es el mismo de 7a/M1, que usa
-- add column if not exists y conserva este.
alter table public.productos
  add column if not exists anticipo_minimo_monto numeric(10,2) check (anticipo_minimo_monto > 0),
  add column if not exists preventa_cancelada_en timestamptz,
  add column if not exists pais_origen text
    check (pais_origen is null or length(btrim(pais_origen)) between 2 and 60);

-- variantes (A.5 RL-13; H3: los CHECK de anticipo están en productos)
alter table public.variantes
  add column if not exists detalles_empaque text
    check (detalles_empaque is null or length(btrim(detalles_empaque)) between 3 and 300);

-- saldos_a_favor (§2.1 punto 12; H1: expira_en ya existe como date)
alter table public.saldos_a_favor
  add column if not exists monto_original numeric(10,2);

-- ── A3 · tablas nuevas (Tarea 2) ────────────────────────────────────────────

create table if not exists public.terminos_versiones (
  version         text primary key check (version ~ '^\d+\.\d+$'),
  publicado_en    timestamptz not null default now(),
  texto           text not null check (char_length(btrim(texto)) > 0),
  sha256          text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  incluye_pena_l2 boolean not null,
  publicado_por   uuid
);

create table if not exists public.pedido_accesos (
  id            uuid primary key default gen_random_uuid(),
  pedido_id     uuid not null references public.pedidos(id),
  token_hash    bytea not null unique,
  aviso_id      bigint unique,
  origen        text not null check (origen in ('checkout','correo','recuperacion','rotacion','panel')),
  creado_en     timestamptz not null default now(),
  expira_en     timestamptz not null,
  ultimo_uso_en timestamptz,
  revocado_en   timestamptz
);
create index if not exists idx_pedido_accesos_pedido on public.pedido_accesos(pedido_id);

create table if not exists public.codigos_acceso (
  id               uuid primary key default gen_random_uuid(),
  pedido_id        uuid not null references public.pedidos(id),
  proposito        text not null check (proposito in ('recuperar_enlace','confirmar_compensacion','cancelar_compra')),
  codigo_hash      bytea not null,
  contexto_hash    bytea,
  creado_en        timestamptz not null default now(),
  expira_en        timestamptz not null,
  intentos         smallint not null default 0,
  usado_en         timestamptz,
  invalidado_en    timestamptz,
  envio_fallido_en timestamptz
);
create index if not exists idx_codigos_acceso_pedido
  on public.codigos_acceso(pedido_id, proposito, creado_en desc);

-- datos nunca lleva datos personales ni secretos; render, sin dirección ni token.
create table if not exists public.avisos (
  id            bigint generated always as identity primary key,
  pedido_id     uuid references public.pedidos(id),
  tipo          text not null,
  para          text not null check (para in ('clienta','tienda')),
  datos         jsonb not null default '{}'::jsonb,
  render        jsonb,
  clave_idem    text unique,
  creado_en     timestamptz not null default now(),
  caduca_en     timestamptz not null,
  enviar_desde  timestamptz not null default now(),
  tomado_en     timestamptz,
  enviado_en    timestamptz,
  intentos      smallint not null default 0,
  ultimo_error  text,
  descartado_en timestamptz,
  rebotado_en   timestamptz
);
create index if not exists idx_avisos_pendientes on public.avisos(enviar_desde)
  where enviado_en is null and descartado_en is null;
create index if not exists idx_avisos_pedido on public.avisos(pedido_id);

create table if not exists public.avisos_disparos (
  request_id bigint primary key,
  creado_en  timestamptz not null default now()
);

create table if not exists public.procesos_incidencias (
  id        bigint generated always as identity primary key,
  proceso   text not null,
  pedido_id uuid references public.pedidos(id),
  error     text,
  creado_en timestamptz not null default now()
);

-- H8: los 4 puntos de entrega de src/lib/constantes.ts:52 (PUNTOS_ENTREGA_ACAPULCO).
-- responder_antes_de lo llena 3e al insertar (= solicitada_en + 15 días si no es revocación).
create table if not exists public.devoluciones (
  id                  uuid primary key default gen_random_uuid(),
  pedido_id           uuid not null references public.pedidos(id),
  tipo                text not null check (tipo in ('revocacion','defecto','faltante','distinto','paquete_perdido')),
  pedido_item_ids     uuid[],
  estado              text not null default 'solicitada'
                        check (estado in ('solicitada','recibida','compensada','rechazada')),
  solicitada_en       timestamptz not null default now(),
  avisado_en          timestamptz not null,
  origen_aviso        text not null check (origen_aviso in ('mi_pedido','correo','whatsapp')),
  enviado_en          timestamptz,
  guia_regreso        text,
  medio_regreso       text check (medio_regreso in ('paqueteria','en_persona')),
  punto_entrega       text check (punto_entrega in ('Walmart Las Palmas Diamante (Colosio)','Zócalo de Acapulco',
                                                    'Galerías Acapulco','Galerías Diana')),
  responder_antes_de  timestamptz,
  recibida_en         timestamptz,
  motivo_rechazo      text check (motivo_rechazo in ('pieza_usada','incompleta','sin_empaque')),
  evidencias          text,
  nota                text,
  compensacion_id     uuid,
  creado_por          uuid
);
create index if not exists idx_devoluciones_pedido on public.devoluciones(pedido_id);

create table if not exists public.compensaciones (
  id                    uuid primary key default gen_random_uuid(),
  pedido_id             uuid not null references public.pedidos(id),
  pedido_item_ids       uuid[],
  pago_id               uuid references public.pagos(id),
  causa                 text not null check (causa in ('proveedor','retraso','no_liquidado','pago_tardio',
                                                       'cancelacion_con_pago','excedente','revocacion','defecto',
                                                       'paqueteria','envio_no_prestado')),
  opciones              text[] not null check (cardinality(opciones) >= 1 and
                          opciones <@ array['reembolso','credito','esperar','efectivo','abonar_saldo']),
  propuesta_en          timestamptz,
  reclamado_en          timestamptz,
  monto_de_pago         numeric(10,2) not null default 0 check (monto_de_pago >= 0),
  monto_de_saldo        numeric(10,2) not null default 0 check (monto_de_saldo >= 0),
  monto_base            numeric(10,2) generated always as (monto_de_pago + monto_de_saldo) stored,
  bono_pct              numeric(5,2) not null default 0 check (bono_pct between 0 and 100),
  monto_bonificacion    numeric(10,2) not null default 0 check (monto_bonificacion >= 0),
  estado                text not null default 'esperando_eleccion'
                          check (estado in ('propuesta','esperando_eleccion','por_transferir','transferido',
                                            'credito_pendiente_cuenta','credito_emitido','sin_efecto','cancelada')),
  opcion_elegida        text check (opcion_elegida in ('reembolso','credito','esperar','efectivo','abonar_saldo')),
  monto_transferir      numeric(10,2) check (monto_transferir >= 0),
  monto_credito         numeric(10,2) check (monto_credito >= 0),
  saldo_id              uuid references public.saldos_a_favor(id),
  elegido_en            timestamptz,
  elegido_por           text check (elegido_por in ('clienta_enlace','clienta_cuenta','tienda_whatsapp','sistema')),
  transferir_antes_de   timestamptz,
  disponible_desde      timestamptz,
  transferido_en        timestamptz,
  transferido_por       uuid,
  referencia            text,
  ruta_comprobante_transferencia text,
  devuelta_en           timestamptz,
  motivo_devolucion     text,
  -- D12 (2026-11-29): un pago con Mercado Pago se devuelve desde la cuenta de MP de la dueña.
  medio_devolucion      text check (medio_devolucion in ('transferencia','efectivo','mercadopago')),
  punto_entrega         text check (punto_entrega in ('Walmart Las Palmas Diamante (Colosio)','Zócalo de Acapulco',
                                                      'Galerías Acapulco','Galerías Diana')),
  entregado_efectivo_en timestamptz,
  constancia            jsonb,
  descarte_motivo       text check (descarte_motivo in ('ya_llego','si_viene_con_fecha')),
  sin_caducidad         boolean not null default false,
  devolucion_id         uuid references public.devoluciones(id),
  nota                  text,
  creado_por            uuid,
  creado_en             timestamptz not null default now(),
  actualizado_en        timestamptz not null default now(),
  constraint chk_compensaciones_monto_base check (monto_de_pago + monto_de_saldo > 0)
);
create index if not exists idx_compensaciones_pedido on public.compensaciones(pedido_id);
create unique index if not exists uq_compensaciones_saldo on public.compensaciones(saldo_id)
  where saldo_id is not null;
create unique index if not exists uq_compensaciones_pago_causa on public.compensaciones(pago_id, causa)
  where pago_id is not null and estado not in ('cancelada','sin_efecto');

-- Una compensación viva por renglón (§1.5). La fila se borra al cancelar o dejar sin efecto.
create table if not exists public.compensacion_renglones (
  pedido_item_id  uuid primary key references public.pedido_items(id),
  compensacion_id uuid not null references public.compensaciones(id)
);

-- Se purga 60 días después de transferir (3f). Sin bitácora.
create table if not exists public.compensacion_cuentas (
  compensacion_id uuid primary key references public.compensaciones(id),
  clabe           text check (clabe ~ '^\d{18}$'),
  clabe_ultimos4  text,
  titular         text,
  banco           text,
  purgada_en      timestamptz
);

create table if not exists public.dias_inhabiles (
  fecha      date primary key,
  motivo     text not null,
  fijo       boolean not null default false,
  creado_por uuid,
  creado_en  timestamptz not null default now()
);

-- ── A4 · llaves, índices y CHECK con guardas (Tarea 2) ──────────────────────

alter table public.pedidos drop constraint if exists fk_pedidos_version_terminos;
alter table public.pedidos add constraint fk_pedidos_version_terminos
  foreign key (version_terminos) references public.terminos_versiones(version);
alter table public.comprobantes drop constraint if exists fk_comprobantes_acceso;
alter table public.comprobantes add constraint fk_comprobantes_acceso
  foreign key (acceso_id) references public.pedido_accesos(id);
alter table public.devoluciones drop constraint if exists fk_devoluciones_compensacion;
alter table public.devoluciones add constraint fk_devoluciones_compensacion
  foreign key (compensacion_id) references public.compensaciones(id);

-- Tope de 6 dígitos por parte: el orden usa string_to_array(version)::int[] y un
-- número enorme lo rompería (y con él obtener_config_publica). Nace vacía: sin guarda.
alter table public.terminos_versiones drop constraint if exists chk_terminos_version;
alter table public.terminos_versiones add constraint chk_terminos_version
  check (version ~ '^\d{1,6}\.\d{1,6}$');

-- pagos.concepto agrega 'envio_extra' (A.1.1)
select pg_temp._guarda_0036('chk_pagos_concepto_dominio',
  $q$select id from public.pagos where concepto not in ('completo','anticipo','saldo','envio_extra')$q$);
alter table public.pagos drop constraint if exists chk_pagos_concepto_dominio;
alter table public.pagos add constraint chk_pagos_concepto_dominio
  check (concepto in ('completo','anticipo','saldo','envio_extra'));

alter table public.pagos drop constraint if exists chk_pagos_monto_recibido;
alter table public.pagos add constraint chk_pagos_monto_recibido
  check (monto_recibido is null or monto_recibido >= monto);

-- comprobantes: «lo vi en mi banco» no trae archivo, pero sí una nota del panel.
-- coalesce: un CHECK que da NULL se acepta; sin él, nota o motivo nulos pasarían.
select pg_temp._guarda_0036('chk_comprobantes_archivo_o_nota',
  $q$select id from public.comprobantes where archivo_url is null
     and not (origen = 'panel' and coalesce(char_length(btrim(nota)), 0) >= 5)$q$);
alter table public.comprobantes drop constraint if exists chk_comprobantes_archivo_o_nota;
alter table public.comprobantes add constraint chk_comprobantes_archivo_o_nota
  check (archivo_url is not null or (origen = 'panel' and coalesce(char_length(btrim(nota)), 0) >= 5));
alter table public.comprobantes drop constraint if exists chk_comprobantes_motivo_rechazo;
alter table public.comprobantes add constraint chk_comprobantes_motivo_rechazo
  check (estado_revision <> 'rechazado' or coalesce(char_length(btrim(motivo_rechazo)), 0) between 5 and 500);

-- pedido_items
alter table public.pedido_items drop constraint if exists chk_pedido_items_piezas_apartadas;
alter table public.pedido_items add constraint chk_pedido_items_piezas_apartadas
  check (piezas_apartadas between 0 and cantidad);
alter table public.pedido_items drop constraint if exists chk_pedido_items_apartadas_solo_preventa;
alter table public.pedido_items add constraint chk_pedido_items_apartadas_solo_preventa
  check (piezas_apartadas = 0 or es_preventa);
alter table public.pedido_items drop constraint if exists chk_pedido_items_cancelacion;
alter table public.pedido_items add constraint chk_pedido_items_cancelacion
  check ((cancelado_en is null) = (cancelacion_causa is null));
select pg_temp._guarda_0036('chk_pedido_items_anticipo_tope',
  $q$select id from public.pedido_items where anticipo_monto > precio_unitario * cantidad$q$);
alter table public.pedido_items drop constraint if exists chk_pedido_items_anticipo_tope;
alter table public.pedido_items add constraint chk_pedido_items_anticipo_tope
  check (anticipo_monto <= precio_unitario * cantidad) not valid;
alter table public.pedido_items validate constraint chk_pedido_items_anticipo_tope;

-- productos (H3): porcentaje libre de 1 a 100, o monto mínimo por pieza; uno solo.
select pg_temp._guarda_0036('chk_anticipo_pct',
  $q$select id from public.productos where anticipo_pct is not null and anticipo_pct not between 1 and 100$q$);
alter table public.productos drop constraint if exists chk_anticipo_pct;
alter table public.productos add constraint chk_anticipo_pct
  check (anticipo_pct is null or anticipo_pct between 1 and 100);
select pg_temp._guarda_0036('chk_preventa_anticipo',
  $q$select id from public.productos
      where not ((es_preventa and num_nonnulls(anticipo_pct, anticipo_minimo_monto) = 1)
              or (not es_preventa and anticipo_pct is null and anticipo_minimo_monto is null))$q$);
alter table public.productos drop constraint if exists chk_preventa_anticipo;
alter table public.productos add constraint chk_preventa_anticipo
  check ((es_preventa and num_nonnulls(anticipo_pct, anticipo_minimo_monto) = 1)
      or (not es_preventa and anticipo_pct is null and anticipo_minimo_monto is null));

-- Índices de §2.1 y A.1.1
select pg_temp._guarda_0036('uq_pagos_inicial_pendiente',
  $q$select pedido_id from public.pagos
      where estado = 'pendiente' and concepto in ('completo','anticipo') and tipo = 'transferencia_manual'
      group by pedido_id having count(*) > 1$q$);
create unique index if not exists uq_pagos_inicial_pendiente on public.pagos(pedido_id)
  where estado = 'pendiente' and concepto in ('completo','anticipo') and tipo = 'transferencia_manual';
-- Un cargo de envío extra vivo por pedido; uno vencido se cierra (cerrado_en) y deja crear otro (A.1.1).
create unique index if not exists uq_pagos_envio_extra_pendiente on public.pagos(pedido_id)
  where estado = 'pendiente' and concepto = 'envio_extra' and cerrado_en is null;
create index if not exists idx_pagos_vence on public.pagos(vence_en) where estado = 'pendiente';
select pg_temp._guarda_0036('uq_pagos_referencia_aprobada',
  $q$select referencia_externa from public.pagos
      where tipo = 'transferencia_manual' and estado = 'aprobado' and referencia_externa is not null
      group by referencia_externa having count(*) > 1$q$);
create unique index if not exists uq_pagos_referencia_aprobada on public.pagos(referencia_externa)
  where tipo = 'transferencia_manual' and estado = 'aprobado' and referencia_externa is not null;
select pg_temp._guarda_0036('uq_comprobantes_archivo',
  $q$select archivo_url from public.comprobantes where archivo_url is not null
      group by archivo_url having count(*) > 1$q$);
create unique index if not exists uq_comprobantes_archivo on public.comprobantes(archivo_url)
  where archivo_url is not null;
create index if not exists idx_comprobantes_revision on public.comprobantes(pago_id)
  where estado_revision = 'en_revision';
create index if not exists idx_comprobantes_subido on public.comprobantes(subido_en);
create index if not exists idx_comprobantes_sha on public.comprobantes(sha256) where sha256 is not null;
create index if not exists idx_items_llegada on public.pedido_items(variante_id) where piezas_apartadas > 0;

-- I4 (§1.7): stock_reservado = Σ contado de los pedidos que sostienen la reserva
-- (abiertos sin pago aprobado ni rechazado, más las contra entregas de legado en
-- logística sin pago aprobado) + Σ piezas_apartadas. Lo usan el informe y las pruebas.
create or replace function public._descuadre_reservas(p_variantes uuid[] default null)
returns table (variante_id uuid, reservado int, esperado int)
language sql
stable
security definer
set search_path = ''
as $$
  with contado as (
    select pi.variante_id, sum(pi.cantidad)::int as u
      from public.pedido_items pi
      join public.pedidos p on p.id = pi.pedido_id
     where not pi.es_preventa and pi.variante_id is not null
       and ((p.estado in ('pendiente_pago','por_validar','preventa_anticipo')
             and not exists (select 1 from public.pagos g
                              where g.pedido_id = p.id and g.estado in ('aprobado','rechazado')))
         or (p.metodo_pago = 'contra_entrega' and p.estado in ('en_preparacion','enviado','en_reparto')
             and not exists (select 1 from public.pagos g where g.pedido_id = p.id and g.estado = 'aprobado')))
     group by pi.variante_id
  ), apartado as (
    select pi.variante_id, sum(pi.piezas_apartadas)::int as u
      from public.pedido_items pi
     where pi.piezas_apartadas > 0 and pi.variante_id is not null
     group by pi.variante_id
  )
  select i.variante_id, i.stock_reservado, coalesce(c.u, 0) + coalesce(a.u, 0)
    from public.inventario i
    left join contado c on c.variante_id = i.variante_id
    left join apartado a on a.variante_id = i.variante_id
   where (p_variantes is null or i.variante_id = any (p_variantes))
     and i.stock_reservado <> coalesce(c.u, 0) + coalesce(a.u, 0)
   order by i.variante_id;
$$;
revoke all on function public._descuadre_reservas(uuid[]) from public, anon, authenticated, service_role;

-- ── A5 · RLS, políticas de solo SELECT y bucket (Tarea 3) ───────────────────

-- Tablas nuevas: RLS forzada y sin escritura directa. Escriben solo funciones
-- SECURITY DEFINER; se concede únicamente el SELECT que pide su política.
do $$
declare
  t text;
begin
  foreach t in array array['pedido_accesos','codigos_acceso','avisos','avisos_disparos','procesos_incidencias',
                           'compensaciones','compensacion_renglones','compensacion_cuentas','devoluciones',
                           'dias_inhabiles','terminos_versiones'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;

grant select on public.avisos, public.devoluciones, public.dias_inhabiles,
                public.procesos_incidencias, public.compensaciones, public.compensacion_cuentas
  to authenticated;
grant select on public.terminos_versiones to anon, authenticated;

drop policy if exists avisos_select_personal on public.avisos;
create policy avisos_select_personal on public.avisos
  for select to authenticated using (public.es_personal('{administradora,auxiliar}'));
drop policy if exists devoluciones_select_personal on public.devoluciones;
create policy devoluciones_select_personal on public.devoluciones
  for select to authenticated using (public.es_personal('{administradora,auxiliar}'));
drop policy if exists dias_inhabiles_select_personal on public.dias_inhabiles;
create policy dias_inhabiles_select_personal on public.dias_inhabiles
  for select to authenticated using (public.es_personal('{administradora,auxiliar}'));
drop policy if exists procesos_incidencias_select_administradora on public.procesos_incidencias;
create policy procesos_incidencias_select_administradora on public.procesos_incidencias
  for select to authenticated using (public.es_administradora());
drop policy if exists compensaciones_select_administradora on public.compensaciones;
create policy compensaciones_select_administradora on public.compensaciones
  for select to authenticated using (public.es_administradora());
drop policy if exists compensacion_cuentas_select_administradora on public.compensacion_cuentas;
create policy compensacion_cuentas_select_administradora on public.compensacion_cuentas
  for select to authenticated using (public.es_administradora());
drop policy if exists terminos_versiones_select_publico on public.terminos_versiones;
create policy terminos_versiones_select_publico on public.terminos_versiones
  for select to anon, authenticated using (true);

-- §1.7: el personal solo LEE estas tablas; escriben las RPC SECURITY DEFINER.
-- La tienda web no les escribe directo (verificado con grep): el editor de
-- productos ajusta el stock con la RPC ajustar_inventario (cb3320b), que deja
-- el movimiento en la bitácora; de movimientos_inventario solo lee.
drop policy if exists pagos_admin_all on public.pagos;
create policy pagos_admin_all on public.pagos
  for select to authenticated using (public.es_admin());
drop policy if exists pedido_items_admin_all on public.pedido_items;
create policy pedido_items_admin_all on public.pedido_items
  for select to authenticated using (public.es_admin());
drop policy if exists saldos_a_favor_admin_all on public.saldos_a_favor;
create policy saldos_a_favor_admin_all on public.saldos_a_favor
  for select to authenticated using (public.es_admin());
drop policy if exists comprobantes_admin_all on public.comprobantes;
create policy comprobantes_admin_all on public.comprobantes
  for select to authenticated using (public.es_admin());
drop policy if exists movimientos_inventario_admin_all on public.movimientos_inventario;
create policy movimientos_inventario_admin_all on public.movimientos_inventario
  for select to authenticated using (public.es_admin());

-- Verificación cruzada (C1 de 3j): con 0005 cualquier personal activo (auxiliar o
-- almacén) escribía `configuracion` por REST, incluidas `pedido_confiable`,
-- `mercadopago` y las reglas L2. Lee todo el personal (el trigger invoker de
-- escritura directa la lee); escribe solo la administradora, como el panel.
drop policy if exists configuracion_admin_all on public.configuracion;
create policy configuracion_admin_all on public.configuracion
  for select to authenticated using (public.es_admin());
drop policy if exists configuracion_escribe_administradora on public.configuracion;
create policy configuracion_escribe_administradora on public.configuracion
  for all to authenticated using (public.es_administradora()) with check (public.es_administradora());

-- Bucket privado de los comprobantes de reembolso. Solo la administradora lee;
-- nadie sube directo: el servidor firma la subida (3j).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('reembolsos', 'reembolsos', false, 5242880,
        array['image/png','image/jpeg','image/webp','application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists reembolsos_select_administradora on storage.objects;
create policy reembolsos_select_administradora on storage.objects
  for select to authenticated using (bucket_id = 'reembolsos' and public.es_administradora());

-- ── A6 · configuración y obtener_config_publica (Tarea 4) ───────────────────

-- Mapa §3.4. Los datos de la dueña (proveedor, tarifas desde 4 piezas, tiempos
-- de entrega, correos de la tienda) nacen vacíos: los exige 0036_activar (3k).
-- Los plazos se COPIAN a cada pago al crearlo: cambiarlos no altera pedidos hechos.
insert into public.configuracion (clave, valor) values
  ('pedido_confiable', '{"activo": false, "activado_en": null}'),
  ('plazos', '{"transferencia_horas": 48, "recordatorio_horas_antes": 24, "reintento_horas": 48,
               "contra_entrega_horas": 72, "mercadopago_horas": 24, "liquidar_dias": 7,
               "recordatorio_liquidar_horas_antes": 48, "gracia_liquidar_dias": 3, "tardio_dias": 7,
               "retraso_dias": 90, "llegada_sin_fecha_dias": 60, "enlace_dias": 30, "codigo_minutos": 15,
               "max_en_revision": 3, "max_comprobantes": 8, "max_rechazos": 3, "subidas_dia_pago": 6,
               "cuota_mb_dia": 300, "cuota_subidas_dia": 400, "devolucion_envio_dias_habiles": 10,
               "reembolso_dias_habiles": 5, "retraso_oferta_dias_habiles": 3,
               "pena_preventa_tope": "todo_lo_adelantado", "envio_extra_lo_paga_clienta": true}'),
  ('preventa_no_liquidada', '"saldo_a_favor"'),
  ('preventa_no_liquidada_legado', '"saldo_a_favor"'),
  ('tarifas_envio_desde_4', '{}'),
  ('proveedor', '{}'),
  ('tiempos_entrega', '{"paqueteria": {}, "acapulco": ""}'),
  ('avisos', '{"pausado": false, "correos_tienda": []}'),
  ('compensaciones_preventa', '{"bono_activo": false, "bono_pct": 10, "detector_retraso_activo": false}'),
  ('horario_atencion', '{"texto": "lunes a viernes de 11:00 a 17:00 (hora del Centro)"}'),
  ('mostrar_agotados', 'true'),
  ('mercadopago', '{"activo": false}'),
  ('banderas_legales', '{"consentimiento_expreso_clabe": false, "revocacion_descuenta_envio": false}')
on conflict (clave) do nothing;

-- Misma firma; conserva las 4 claves de 0034 (config-publica.ts las lee) y
-- agrega lo de la fase 3 (spec §2.1; mapa §3.4).
create or replace function public.obtener_config_publica()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with c as (select clave, valor from public.configuracion)
  select coalesce((select jsonb_object_agg(c.clave, c.valor) from c
                    where c.clave in ('tarifas_envio','umbral_envio_gratis','datos_bancarios','contacto',
                                      'horario_atencion','proveedor','tiempos_entrega','mostrar_agotados',
                                      'tarifas_envio_desde_4','preventa_no_liquidada',
                                      'preventa_no_liquidada_legado','banderas_legales')), '{}'::jsonb)
    || jsonb_build_object(
         -- Verificación cruzada (C4 de 3h, 12 de 3g): la copia legal sigue la pena que se cobra.
         'pena_preventa_tope',
           (select c.valor ->> 'pena_preventa_tope' from c where c.clave = 'plazos'),
         'plazos_publicos', (select jsonb_build_object(
             'transferencia_horas', (c.valor ->> 'transferencia_horas')::numeric,
             'contra_entrega_horas', (c.valor ->> 'contra_entrega_horas')::numeric,
             'liquidar_dias', (c.valor ->> 'liquidar_dias')::numeric,
             'gracia_liquidar_dias', (c.valor ->> 'gracia_liquidar_dias')::numeric,
             'devolucion_dias_habiles', 5,
             'reembolso_dias_habiles', (c.valor ->> 'reembolso_dias_habiles')::numeric)
           from c where c.clave = 'plazos'),
         'pedido_confiable_activo',
           coalesce((select (c.valor ->> 'activo')::boolean from c where c.clave = 'pedido_confiable'), false),
         'avisos_activos',
           coalesce((select (c.valor ->> 'activo')::boolean from c where c.clave = 'pedido_confiable'), false)
           and not coalesce((select (c.valor ->> 'pausado')::boolean from c where c.clave = 'avisos'), false),
         'mercadopago_activo',
           coalesce((select (c.valor ->> 'activo')::boolean from c where c.clave = 'mercadopago'), false),
         'terminos_version_vigente',
           (select t.version from public.terminos_versiones t
             order by t.publicado_en desc, string_to_array(t.version, '.')::int[] desc limit 1));
$$;
revoke all on function public.obtener_config_publica() from public;
grant execute on function public.obtener_config_publica() to anon, authenticated, service_role;

-- A.5: el encendido exige estos datos completos (RFC de 12 o 13, CP de 5 dígitos).
create or replace function public._proveedor_completo(p_valor jsonb)
returns boolean
language sql
immutable
security definer
set search_path = ''
as $$
  select coalesce(
    jsonb_typeof(p_valor) = 'object'
    and length(btrim(coalesce(p_valor ->> 'nombre_comercial', ''))) >= 2
    and p_valor ->> 'tipo_persona' in ('fisica', 'moral')
    and length(btrim(coalesce(p_valor ->> 'titular_o_razon_social', ''))) >= 3
    and upper(btrim(coalesce(p_valor ->> 'rfc', ''))) ~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$'
    and length(btrim(coalesce(p_valor #>> '{domicilio,calle}', ''))) > 0
    and length(btrim(coalesce(p_valor #>> '{domicilio,numero}', ''))) > 0
    and length(btrim(coalesce(p_valor #>> '{domicilio,colonia}', ''))) > 0
    and coalesce(p_valor #>> '{domicilio,cp}', '') ~ '^[0-9]{5}$'
    and length(btrim(coalesce(p_valor #>> '{domicilio,municipio}', ''))) > 0
    and length(btrim(coalesce(p_valor #>> '{domicilio,estado}', ''))) > 0
    and regexp_replace(coalesce(p_valor ->> 'telefono', ''), '[^0-9]', '', 'g') ~ '^[0-9]{10}$'
    and coalesce(p_valor ->> 'correo', '') ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$',
    false);
$$;
revoke all on function public._proveedor_completo(jsonb) from public, anon, authenticated, service_role;

-- Mismo algoritmo que esClabeValida (src/lib/validacion.ts:57): pesos 3, 7, 1.
create or replace function public._clabe_valida(p_clabe text)
returns boolean
language sql
immutable
security definer
set search_path = ''
as $$
  select case
    when coalesce(p_clabe, '') !~ '^[0-9]{18}$' then false
    else (10 - ((select sum((substr(p_clabe, i, 1)::int * (array[3, 7, 1])[((i - 1) % 3) + 1]) % 10)
                   from generate_series(1, 17) as i)::int % 10)) % 10 = substr(p_clabe, 18, 1)::int
  end;
$$;
revoke all on function public._clabe_valida(text) from public, anon, authenticated, service_role;

-- A.5, decisión 8: piezas = Σ cantidad de todo el pedido (existencia y preventa).
create or replace function public._tarifa_envio(p_paqueteria public.paqueteria, p_piezas int)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  -- shortcut: sin la tarifa desde 4 piezas (dato pendiente de la dueña) se cobra
  -- la de 1 a 3; 0036_activar (3k) exige las tres paqueterías antes de encender.
  select coalesce(
    case when p_piezas >= 4
         then (public._config('tarifas_envio_desde_4') ->> p_paqueteria::text)::numeric end,
    (public._config('tarifas_envio') ->> p_paqueteria::text)::numeric);
$$;
revoke all on function public._tarifa_envio(public.paqueteria, int) from public, anon, authenticated, service_role;

-- ── A7 · fechas, días inhábiles y términos (Tarea 5) ────────────────────────

-- Fechas en hora del Centro (America/Mexico_City no tiene horario de verano desde 2022).
create or replace function public._fin_de_dia(p_t timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select ((p_t at time zone 'America/Mexico_City')::date + time '23:59:59') at time zone 'America/Mexico_City'
$$;
revoke all on function public._fin_de_dia(timestamptz) from public, anon, authenticated, service_role;

create or replace function public._fin_de_mes(p_d date)
returns date
language sql
immutable
security definer
set search_path = ''
as $$ select (date_trunc('month', p_d::timestamp) + interval '1 month - 1 day')::date $$;
revoke all on function public._fin_de_mes(date) from public, anon, authenticated, service_role;

-- A.1.2: la contra entrega vence a las 72 h corridas, sin recorrer a día hábil.
create or replace function public._vence_contra_entrega(p_t timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$ select p_t + interval '72 hours' $$;
revoke all on function public._vence_contra_entrega(timestamptz) from public, anon, authenticated, service_role;

-- Semilla (A.2): art. 74 de la LFT con los lunes móviles ya calculados, más los
-- inhábiles bancarios (Jueves y Viernes Santo, 2 de noviembre y 12 de diciembre).
-- fijo = true: no se borran ni se editan desde la tienda web.
insert into public.dias_inhabiles (fecha, motivo, fijo) values
  ('2026-01-01', 'Año Nuevo (LFT art. 74)', true),
  ('2026-02-02', 'Día de la Constitución, primer lunes de febrero (LFT art. 74)', true),
  ('2026-03-16', 'Natalicio de Benito Juárez, tercer lunes de marzo (LFT art. 74)', true),
  ('2026-04-02', 'Jueves Santo (inhábil bancario)', true),
  ('2026-04-03', 'Viernes Santo (inhábil bancario)', true),
  ('2026-05-01', 'Día del Trabajo (LFT art. 74)', true),
  ('2026-09-16', 'Día de la Independencia (LFT art. 74)', true),
  ('2026-11-02', 'Día de Muertos (inhábil bancario)', true),
  ('2026-11-16', 'Día de la Revolución, tercer lunes de noviembre (LFT art. 74)', true),
  ('2026-12-12', 'Día de la Virgen de Guadalupe (inhábil bancario)', true),
  ('2026-12-25', 'Navidad (LFT art. 74)', true),
  ('2027-01-01', 'Año Nuevo (LFT art. 74)', true),
  ('2027-02-01', 'Día de la Constitución, primer lunes de febrero (LFT art. 74)', true),
  ('2027-03-15', 'Natalicio de Benito Juárez, tercer lunes de marzo (LFT art. 74)', true),
  ('2027-03-25', 'Jueves Santo (inhábil bancario)', true),
  ('2027-03-26', 'Viernes Santo (inhábil bancario)', true),
  ('2027-05-01', 'Día del Trabajo (LFT art. 74)', true),
  ('2027-09-16', 'Día de la Independencia (LFT art. 74)', true),
  ('2027-11-02', 'Día de Muertos (inhábil bancario)', true),
  ('2027-11-15', 'Día de la Revolución, tercer lunes de noviembre (LFT art. 74)', true),
  ('2027-12-12', 'Día de la Virgen de Guadalupe (inhábil bancario)', true),
  ('2027-12-25', 'Navidad (LFT art. 74)', true),
  ('2028-01-01', 'Año Nuevo (LFT art. 74)', true),
  ('2028-02-07', 'Día de la Constitución, primer lunes de febrero (LFT art. 74)', true),
  ('2028-03-20', 'Natalicio de Benito Juárez, tercer lunes de marzo (LFT art. 74)', true),
  ('2028-04-13', 'Jueves Santo (inhábil bancario)', true),
  ('2028-04-14', 'Viernes Santo (inhábil bancario)', true),
  ('2028-05-01', 'Día del Trabajo (LFT art. 74)', true),
  ('2028-09-16', 'Día de la Independencia (LFT art. 74)', true),
  ('2028-11-02', 'Día de Muertos (inhábil bancario)', true),
  ('2028-11-20', 'Día de la Revolución, tercer lunes de noviembre (LFT art. 74)', true),
  ('2028-12-12', 'Día de la Virgen de Guadalupe (inhábil bancario)', true),
  ('2028-12-25', 'Navidad (LFT art. 74)', true)
on conflict (fecha) do nothing;

-- Fuera de una migración (auth.role() con valor) nadie toca un día fijo.
create or replace function public._dias_inhabiles_fijos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') in ('anon', 'authenticated', 'service_role') then
    if tg_op in ('UPDATE', 'DELETE') and old.fijo then
      raise exception 'DIA_FIJO_INMUTABLE';
    end if;
    if tg_op in ('INSERT', 'UPDATE') and new.fijo then
      raise exception 'DIA_FIJO_INMUTABLE';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function public._dias_inhabiles_fijos() from public, anon, authenticated, service_role;
drop trigger if exists trg_dias_inhabiles_fijos on public.dias_inhabiles;
create trigger trg_dias_inhabiles_fijos
  before insert or update or delete on public.dias_inhabiles
  for each row execute function public._dias_inhabiles_fijos();

-- Bitácora (spec §2.1 trigger 6). audit_pedido() usa new.id y esta tabla tiene
-- llave por fecha, así que lleva su propia función. Se crea DESPUÉS de la semilla.
create or replace function public._audit_dias_inhabiles()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
  values ('dias_inhabiles', null, tg_op,
          case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end);
  return null;
end;
$$;
revoke all on function public._audit_dias_inhabiles() from public, anon, authenticated, service_role;
drop trigger if exists trg_audit_dias_inhabiles on public.dias_inhabiles;
create trigger trg_audit_dias_inhabiles
  after insert or update or delete on public.dias_inhabiles
  for each row execute function public._audit_dias_inhabiles();

-- A.2: días con fecha (hora del Centro) en (desde, hasta]; el día del hecho no cuenta.
-- [P] La clienta no la usa: sin la guarda sería un oráculo de los días de vacaciones
-- (la RLS de dias_inhabiles se los oculta) y un rango enorme gastaría CPU. La guarda
-- solo aplica a quien entra por PostgREST como anon/authenticated; postgres (pg_cron,
-- SQL Editor) y service_role pasan.
create or replace function public.dias_habiles_entre(p_desde timestamptz, p_hasta timestamptz,
                                                     p_solo_fijos boolean default false)
returns int
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') in ('anon', 'authenticated')
     and not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  return (
    select count(*)::int
      from generate_series(((p_desde at time zone 'America/Mexico_City')::date + 1)::timestamp,
                           ((p_hasta at time zone 'America/Mexico_City')::date)::timestamp,
                           interval '1 day') as g(d)
     where extract(isodow from g.d) < 6
       and not exists (select 1 from public.dias_inhabiles di
                        where di.fecha = g.d::date and (di.fijo or not p_solo_fijos))
  );
end;
$$;
revoke all on function public.dias_habiles_entre(timestamptz, timestamptz, boolean) from public, anon;
grant execute on function public.dias_habiles_entre(timestamptz, timestamptz, boolean) to authenticated;

-- 23:59:59 (Centro) del N-ésimo día hábil siguiente. Un plazo de la clienta
-- nunca vence en un día inhábil. Los de la tienda usan p_solo_fijos = true.
create or replace function public._mas_dias_habiles(p_desde timestamptz, p_n int,
                                                    p_solo_fijos boolean default false)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_d      date := (p_desde at time zone 'America/Mexico_City')::date;
  v_cuenta int := 0;
begin
  -- Sin fecha de inicio no hay plazo (las columnas de origen pueden ser NULL).
  -- NULL, infinito o un p_n fuera de 0..366 nunca llegan al while: ahí no avanza.
  if p_desde is null then
    return null;
  end if;
  if not isfinite(p_desde) or p_n is null or p_n < 0 or p_n > 366 then
    raise exception '_mas_dias_habiles: p_desde o p_n fuera de rango (%, %)', p_desde, p_n;
  end if;
  while v_cuenta < p_n loop
    v_d := v_d + 1;
    if extract(isodow from v_d) < 6
       and not exists (select 1 from public.dias_inhabiles di
                        where di.fecha = v_d and (di.fijo or not p_solo_fijos)) then
      v_cuenta := v_cuenta + 1;
    end if;
  end loop;
  return (v_d + time '23:59:59') at time zone 'America/Mexico_City';
end;
$$;
revoke all on function public._mas_dias_habiles(timestamptz, int, boolean) from public, anon, authenticated, service_role;

-- [P: administradora] Agrega un día inhábil propio (vacaciones). Alarga los
-- plazos de la clienta, nunca los de la tienda.
create or replace function public.agregar_dia_inhabil(p_fecha date, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_fecha is null or char_length(btrim(coalesce(p_motivo, ''))) not between 3 and 120 then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  insert into public.dias_inhabiles (fecha, motivo, fijo, creado_por)
  values (p_fecha, btrim(p_motivo), false, auth.uid())
  on conflict (fecha) do nothing;
end;
$$;
revoke all on function public.agregar_dia_inhabil(date, text) from public, anon, authenticated;
grant execute on function public.agregar_dia_inhabil(date, text) to authenticated;

-- A.3: los términos publicados no cambian; la vigente es la de mayor publicado_en.
create or replace function public._terminos_inmutables()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'TERMINOS_INMUTABLES';
end;
$$;
revoke all on function public._terminos_inmutables() from public, anon, authenticated, service_role;
drop trigger if exists trg_terminos_inmutables on public.terminos_versiones;
create trigger trg_terminos_inmutables
  before update or delete on public.terminos_versiones
  for each row execute function public._terminos_inmutables();

-- [P: administradora] Lo usa /panel/legales (3j). La versión crece (N.N).
create or replace function public.publicar_terminos(p_version text, p_texto text, p_incluye_pena_l2 boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_vigente text;
  v_fila    public.terminos_versiones;
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_version is null or p_version !~ '^\d{1,6}\.\d{1,6}$' or p_incluye_pena_l2 is null
     or char_length(btrim(coalesce(p_texto, ''))) = 0 then
    raise exception 'VERSION_INVALIDA';
  end if;
  select t.version into v_vigente
    from public.terminos_versiones t
   order by t.publicado_en desc, string_to_array(t.version, '.')::int[] desc
   limit 1;
  if v_vigente is not null
     and (split_part(p_version, '.', 1)::int, split_part(p_version, '.', 2)::int)
         <= (split_part(v_vigente, '.', 1)::int, split_part(v_vigente, '.', 2)::int) then
    raise exception 'VERSION_INVALIDA';
  end if;
  insert into public.terminos_versiones (version, texto, sha256, incluye_pena_l2, publicado_por)
  values (p_version, p_texto, encode(extensions.digest(p_texto, 'sha256'), 'hex'), p_incluye_pena_l2, auth.uid())
  returning * into v_fila;
  return jsonb_build_object('ok', true, 'version', v_fila.version,
                            'publicado_en', v_fila.publicado_en, 'sha256', v_fila.sha256);
end;
$$;
revoke all on function public.publicar_terminos(text, text, boolean) from public, anon, authenticated;
grant execute on function public.publicar_terminos(text, text, boolean) to authenticated;

-- Pública: /legal/terminos?v= (3h) y el pie de los correos (3f).
create or replace function public.obtener_terminos(p_version text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('version', t.version, 'publicado_en', t.publicado_en,
                            'texto', t.texto, 'incluye_pena_l2', t.incluye_pena_l2)
    from public.terminos_versiones t
   where p_version is null or t.version = p_version
   order by t.publicado_en desc, string_to_array(t.version, '.')::int[] desc
   limit 1;
$$;
revoke all on function public.obtener_terminos(text) from public;
grant execute on function public.obtener_terminos(text) to anon, authenticated, service_role;

-- ── A8 · token, acceso y bandeja de avisos (Tarea 6) ────────────────────────

create or replace function public._hash(p_texto text)
returns bytea
language sql
immutable
security definer
set search_path = ''
as $$ select extensions.digest(p_texto, 'sha256') $$;
revoke all on function public._hash(text) from public, anon, authenticated, service_role;

-- 32 bytes al azar en base64url sin relleno: 'skp_' + 43 caracteres.
create or replace function public._nuevo_token()
returns text
language sql
volatile
security definer
set search_path = ''
as $$
  select 'skp_' || translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_')
$$;
revoke all on function public._nuevo_token() from public, anon, authenticated, service_role;

-- La BD guarda solo el hash; el token en claro sale una sola vez.
create or replace function public._emitir_acceso(p_pedido_id uuid, p_origen text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_token text := public._nuevo_token();
begin
  insert into public.pedido_accesos (pedido_id, token_hash, origen, expira_en)
  values (p_pedido_id, public._hash(v_token), p_origen,
          now() + make_interval(days => public._plazo('enlace_dias')::int));
  return v_token;
end;
$$;
revoke all on function public._emitir_acceso(uuid, text) from public, anon, authenticated, service_role;

-- STABLE y sin escrituras: la usan mi_pedido y contexto_subida (3c), que son
-- STABLE. El número se normaliza como _pedido_por_numero (3c).
create or replace function public._acceso_pedido(p_numero text, p_token text, p_auth_uid uuid)
returns table (pedido_id uuid, acceso_id uuid, por_sesion boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_exacto  text := upper(btrim(coalesce(p_numero, '')));
  v_digitos text;
  v_pedido  uuid;
begin
  if v_exacto = '' or length(v_exacto) > 20 then
    return;
  end if;
  if v_exacto ~ '^(SK-?|#)?[0-9]+$' then
    v_digitos := nullif(ltrim(regexp_replace(v_exacto, '[^0-9]', '', 'g'), '0'), '');
  end if;
  select pe.id into v_pedido
    from public.pedidos pe
   where pe.eliminado_en is null
     and pe.numero in (v_exacto,
                       'SK-' || lpad(v_digitos, greatest(5, length(v_digitos)), '0'),
                       '#' || v_digitos)
   order by (pe.numero = v_exacto) desc
   limit 1;
  if v_pedido is null then
    return;
  end if;

  if p_auth_uid is not null and exists (
       select 1 from public.pedidos pe
         join public.clientes cl on cl.id = pe.cliente_id
        where pe.id = v_pedido and cl.auth_user_id = p_auth_uid) then
    return query select v_pedido, null::uuid, true;
    return;
  end if;

  if coalesce(p_token, '') <> '' then
    return query
      select a.pedido_id, a.id, false
        from public.pedido_accesos a
       where a.pedido_id = v_pedido
         and a.token_hash = public._hash(p_token)
         and a.revocado_en is null
         and a.expira_en > now()
       limit 1;
  end if;
end;
$$;
revoke all on function public._acceso_pedido(text, text, uuid) from public, anon, authenticated, service_role;

-- Corte de activación (spec §7): con la tienda apagada el aviso nace descartado
-- y nunca se manda después; el tipo 'prueba' está exento.
create or replace function public._encolar_aviso(p_pedido_id uuid, p_tipo text, p_para text, p_datos jsonb,
                                                 p_clave_idem text, p_caduca_en timestamptz,
                                                 p_enviar_desde timestamptz default now())
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_inactivo boolean := p_tipo <> 'prueba'
    and not coalesce((public._config('pedido_confiable') ->> 'activo')::boolean, false);
  v_id bigint;
begin
  insert into public.avisos (pedido_id, tipo, para, datos, clave_idem, caduca_en, enviar_desde,
                             descartado_en, ultimo_error)
  values (p_pedido_id, p_tipo, p_para, coalesce(p_datos, '{}'::jsonb), p_clave_idem, p_caduca_en,
          coalesce(p_enviar_desde, now()),
          case when v_inactivo then now() end,
          case when v_inactivo then 'inactivo' end)
  on conflict (clave_idem) do nothing
  returning id into v_id;
  if v_id is null then
    select a.id into v_id from public.avisos a where a.clave_idem = p_clave_idem;
  end if;
  return v_id;
end;
$$;
revoke all on function public._encolar_aviso(uuid, text, text, jsonb, text, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;

-- ── A9 · bolsa, compensaciones, saldo y pago de $0 (Tarea 7) ────────────────

-- §2.1 punto 12 y A.5 (decisión 5; H1: expira_en es date): el saldo nuevo vence
-- al año en hora del Centro, salvo el de la regla 'saldo_a_favor' de A.3
-- (bandera saskesita.saldo_sin_caducidad). El monto baja con el uso parcial
-- (0034:240), por eso se guarda el original para cuadrar.
create or replace function public._saldos_monto_original()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.monto_original := coalesce(new.monto_original, new.monto);
  if coalesce(current_setting('saskesita.saldo_sin_caducidad', true), '') = 'on' then
    new.expira_en := null;
  else
    new.expira_en := coalesce(new.expira_en,
      ((now() at time zone 'America/Mexico_City')::date + interval '1 year')::date);
  end if;
  return new;
end;
$$;
revoke all on function public._saldos_monto_original() from public, anon, authenticated, service_role;
drop trigger if exists trg_saldos_monto_original on public.saldos_a_favor;
create trigger trg_saldos_monto_original
  before insert on public.saldos_a_favor
  for each row execute function public._saldos_monto_original();

-- §9.6. R = lo aprobado; S = saldo aplicado; Kp/Ks = compensaciones vivas;
-- Sr = saldo 'otro' devuelto por reponer_credito_pedido (sin compensación).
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
                 where g.pedido_id = p_pedido_id and g.estado = 'aprobado'), 0) as r,
      coalesce((select pe.saldo_aplicado from public.pedidos pe where pe.id = p_pedido_id), 0) as s,
      coalesce((select sum(k.monto_de_pago) from public.compensaciones k
                 where k.pedido_id = p_pedido_id
                   and k.estado not in ('cancelada','sin_efecto','propuesta')), 0) as kp,
      coalesce((select sum(k.monto_de_saldo) from public.compensaciones k
                 where k.pedido_id = p_pedido_id
                   and k.estado not in ('cancelada','sin_efecto','propuesta')), 0) as ks,
      coalesce((select sum(coalesce(sf.monto_original, sf.monto)) from public.saldos_a_favor sf
                 where sf.pedido_origen_id = p_pedido_id and sf.origen = 'otro'
                   and not exists (select 1 from public.compensaciones k where k.saldo_id = sf.id)), 0) as sr
  )
  select v.r, v.s, v.kp, v.ks, v.sr, v.r - v.kp, v.s - v.ks - v.sr from v;
$$;
revoke all on function public._bolsa(uuid) from public, anon, authenticated, service_role;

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
begin
  perform 1 from public.pedidos where id = new.pedido_id for update;
  select coalesce(sum(coalesce(g.monto_recibido, g.monto)), 0) into v_r
    from public.pagos g where g.pedido_id = new.pedido_id and g.estado = 'aprobado';
  select coalesce(pe.saldo_aplicado, 0) into v_s from public.pedidos pe where pe.id = new.pedido_id;
  select coalesce(sum(k.monto_de_pago), 0) + case when v_viva then new.monto_de_pago else 0 end,
         coalesce(sum(k.monto_de_saldo), 0) + case when v_viva then new.monto_de_saldo else 0 end,
         coalesce(sum(k.monto_transferir - k.monto_bonificacion) filter (where k.estado = 'transferido'), 0)
           + case when new.estado = 'transferido'
                  then coalesce(new.monto_transferir, 0) - new.monto_bonificacion else 0 end
    into v_kp, v_ks, v_transf
    from public.compensaciones k
   where k.pedido_id = new.pedido_id and k.id <> new.id
     and k.estado not in ('cancelada','sin_efecto','propuesta');
  select coalesce(sum(coalesce(sf.monto_original, sf.monto)), 0) into v_sr
    from public.saldos_a_favor sf
   where sf.pedido_origen_id = new.pedido_id and sf.origen = 'otro'
     and sf.id is distinct from new.saldo_id
     and not exists (select 1 from public.compensaciones k where k.saldo_id = sf.id and k.id <> new.id);
  if v_kp > v_r or v_ks + v_sr > v_s or v_transf > v_kp then
    raise exception 'BOLSA_EXCEDIDA';
  end if;
  return new;
end;
$$;
revoke all on function public._compensaciones_tope() from public, anon, authenticated, service_role;
drop trigger if exists trg_compensaciones_tope on public.compensaciones;
create trigger trg_compensaciones_tope
  before insert or update on public.compensaciones
  for each row execute function public._compensaciones_tope();

-- [C] Toda compensación nace aquí (3b, 3d, 3e, 3f).
create or replace function public._crear_compensacion(p_pedido_id uuid, p_causa text, p_opciones text[],
                                                      p_monto_de_pago numeric, p_monto_de_saldo numeric,
                                                      p_pago_id uuid default null, p_item_ids uuid[] default null,
                                                      p_estado text default 'esperando_eleccion',
                                                      p_nota text default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_bono jsonb := coalesce(public._config('compensaciones_preventa'), '{}'::jsonb);
  v_id   uuid;
begin
  insert into public.compensaciones (pedido_id, pedido_item_ids, pago_id, causa, opciones,
                                     monto_de_pago, monto_de_saldo, bono_pct, estado, propuesta_en,
                                     nota, creado_por)
  values (p_pedido_id, p_item_ids, p_pago_id, p_causa, p_opciones,
          coalesce(p_monto_de_pago, 0), coalesce(p_monto_de_saldo, 0),
          case when p_causa in ('proveedor','retraso') and coalesce((v_bono ->> 'bono_activo')::boolean, false)
               then coalesce((v_bono ->> 'bono_pct')::numeric, 0) else 0 end,
          coalesce(p_estado, 'esperando_eleccion'),
          case when p_estado = 'propuesta' then now() end,
          p_nota, auth.uid())
  returning id into v_id;
  if p_item_ids is not null then
    insert into public.compensacion_renglones (pedido_item_id, compensacion_id)
    select distinct u, v_id from unnest(p_item_ids) as u;
  end if;
  return v_id;
end;
$$;
revoke all on function public._crear_compensacion(uuid, text, text[], numeric, numeric, uuid, uuid[], text, text)
  from public, anon, authenticated, service_role;

-- [C] Emite el saldo a favor de una compensación (§9.6 «Crédito»; A.4).
create or replace function public._emitir_credito(p_compensacion_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c         public.compensaciones;
  v_pedido  uuid;
  v_cliente uuid;
  v_v       numeric;
  v_monto   numeric;
  v_saldo   uuid;
  v_prev    text;
begin
  select k.pedido_id into v_pedido from public.compensaciones k where k.id = p_compensacion_id;
  if v_pedido is null then
    return null;
  end if;
  perform 1 from public.pedidos where id = v_pedido for update;        -- orden: pedido → compensación
  select * into c from public.compensaciones where id = p_compensacion_id for update;
  if c.saldo_id is not null then
    return c.saldo_id;
  end if;
  if c.estado not in ('esperando_eleccion','por_transferir','credito_pendiente_cuenta') then
    return null;
  end if;

  select pe.cliente_id into v_cliente from public.pedidos pe where pe.id = c.pedido_id;
  select coalesce(sum(pi.anticipo_monto), 0) into v_v
    from public.pedido_items pi where pi.id = any (coalesce(c.pedido_item_ids, '{}'::uuid[]));
  -- El bono solo va sobre V (lo pagado por los renglones cancelados), nunca sobre el envío.
  v_monto := coalesce(c.monto_credito,
                      round(c.monto_base + least(v_v, c.monto_base) * c.bono_pct / 100, 2) + c.monto_bonificacion);

  if v_cliente is null then
    update public.compensaciones
       set estado = 'credito_pendiente_cuenta', opcion_elegida = 'credito',
           monto_credito = v_monto, actualizado_en = now()
     where id = c.id;
    return null;
  end if;

  v_prev := coalesce(current_setting('saskesita.saldo_sin_caducidad', true), '');
  if c.sin_caducidad then
    perform set_config('saskesita.saldo_sin_caducidad', 'on', true);
  end if;
  insert into public.saldos_a_favor (cliente_id, monto, origen, estado, pedido_origen_id)
  values (v_cliente, v_monto,
          (case when c.causa = 'no_liquidado' then 'anticipo_no_liquidado' else 'otro' end)::public.origen_saldo,
          'disponible', c.pedido_id)
  returning id into v_saldo;
  perform set_config('saskesita.saldo_sin_caducidad', v_prev, true);

  update public.compensaciones
     set estado = 'credito_emitido', opcion_elegida = coalesce(opcion_elegida, 'credito'),
         monto_credito = v_monto, saldo_id = v_saldo, elegido_en = coalesce(elegido_en, now()),
         actualizado_en = now()
   where id = c.id;
  return v_saldo;
end;
$$;
revoke all on function public._emitir_credito(uuid) from public, anon, authenticated, service_role;

-- [C] Pago de $0 (a pagar = 0, o envío extra que absorbe la tienda, A.1.1).
-- Orden de locks: pago → pedido → inventario por variante_id.
create or replace function public._aprobar_pago_sin_monto(p_pago_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  g        public.pagos;
  v_estado public.estado_pedido;
  r        record;
begin
  select * into g from public.pagos where id = p_pago_id for update;
  if not found then
    raise exception 'PAGO_INEXISTENTE';
  end if;
  if g.estado = 'aprobado' then
    return;
  end if;
  if g.estado <> 'pendiente' or g.monto <> 0 then
    raise exception 'PAGO_SIN_COMPROBANTE';
  end if;
  select estado into v_estado from public.pedidos where id = g.pedido_id for update;

  if g.concepto = 'envio_extra' then
    update public.pagos set estado = 'aprobado' where id = g.id;
    update public.pedidos set existencia_lista_envio_en = coalesce(existencia_lista_envio_en, now())
     where id = g.pedido_id;
    return;
  end if;

  -- shortcut: no hay saldo de $0 (crear_pago_saldo_preventa exige saldo > 0 y 3d
  -- liquida solo con saldo 0); si algún día aparece, se aprueba en 3d.
  if g.concepto = 'saldo' or v_estado not in ('pendiente_pago','por_validar') then
    raise exception 'PEDIDO_ESTADO_NO_VALIDABLE';
  end if;

  for r in
    select pi.variante_id, sum(pi.cantidad)::int as c
      from public.pedido_items pi
     where pi.pedido_id = g.pedido_id and not pi.es_preventa and pi.variante_id is not null
     group by pi.variante_id
     order by pi.variante_id
  loop
    update public.inventario
       set stock_actual = stock_actual - r.c,
           stock_reservado = greatest(0, stock_reservado - r.c),
           actualizado_en = now()
     where variante_id = r.variante_id;
    insert into public.movimientos_inventario (variante_id, delta, motivo, pedido_id)
    values (r.variante_id, -r.c, 'venta_web', g.pedido_id);
  end loop;

  update public.pagos set estado = 'aprobado' where id = g.id;
  update public.pedidos
     set estado = case when exists (select 1 from public.pedido_items pi
                                     where pi.pedido_id = g.pedido_id and pi.es_preventa)
                       then 'preventa_anticipo'::public.estado_pedido
                       else 'pagado'::public.estado_pedido end
   where id = g.pedido_id;
end;
$$;
revoke all on function public._aprobar_pago_sin_monto(uuid) from public, anon, authenticated, service_role;

-- ── A10 · defensas de pagos, pedidos, inventario, clientes y bitácora (Tarea 8)

-- §1.7 / trigger 4. Solo transferencias: Mercado Pago (revertir_pago_externo) y
-- contra entrega no pasan por aquí. Aplica también dentro de las RPC (postgres).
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
                        where c.pago_id = new.id and c.estado_revision = 'en_revision') then
      raise exception 'PAGO_SIN_COMPROBANTE';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public._pagos_guarda() from public, anon, authenticated, service_role;
drop trigger if exists trg_pagos_guarda on public.pagos;
create trigger trg_pagos_guarda
  before update of estado on public.pagos
  for each row execute function public._pagos_guarda();

-- Trigger 5: al aprobar, la ronda en revisión queda aceptada.
create or replace function public._pagos_sincroniza_comprobantes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.estado = 'pendiente' and new.estado = 'aprobado' then
    update public.comprobantes
       set estado_revision = 'aceptado',
           revisado_por = coalesce(revisado_por, auth.uid()),
           revisado_en = coalesce(revisado_en, now())
     where pago_id = new.id and estado_revision = 'en_revision';
  end if;
  return null;
end;
$$;
revoke all on function public._pagos_sincroniza_comprobantes() from public, anon, authenticated, service_role;
drop trigger if exists trg_pagos_sincroniza_comprobantes on public.pagos;
create trigger trg_pagos_sincroniza_comprobantes
  after update of estado on public.pagos
  for each row execute function public._pagos_sincroniza_comprobantes();

-- Trigger 8. Así cancelar_pedido, revertir_pago_externo y el 0035 quedan intactas.
-- Solo cuenta lo que ESTE update trae: un pedido reactivado y vuelto a cancelar
-- no hereda el origen ni la fecha de la cancelación anterior.
create or replace function public._pedidos_origen_cancelacion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.estado = 'cancelado' and old.estado is distinct from 'cancelado' then
    new.cancelado_en := coalesce(
      case when new.cancelado_en is distinct from old.cancelado_en then new.cancelado_en end, now());
    new.cancelado_origen := coalesce(
      case when new.cancelado_origen is distinct from old.cancelado_origen then new.cancelado_origen end,
      case when (new.cancelado_por is not null and new.cancelado_por is distinct from old.cancelado_por)
                or auth.uid() is not null
           then 'panel' else 'sistema' end);
  elsif new.estado = 'entregado' and old.estado is distinct from 'entregado' then
    -- A.2: los 5 días hábiles corren desde aquí; el panel marca «Entregado» con un UPDATE directo.
    new.entregado_en := coalesce(new.entregado_en, now());
  end if;
  return new;
end;
$$;
revoke all on function public._pedidos_origen_cancelacion() from public, anon, authenticated, service_role;
drop trigger if exists trg_pedidos_origen_cancelacion on public.pedidos;
create trigger trg_pedidos_origen_cancelacion
  before update of estado on public.pedidos
  for each row execute function public._pedidos_origen_cancelacion();

-- Trigger 9: cubre todas las vías de cancelación. Idempotente: las piezas quedan en 0.
create or replace function public._pedidos_libera_apartados()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  if new.estado = 'cancelado' and old.estado is distinct from 'cancelado' then
    for r in
      select pi.variante_id, sum(pi.piezas_apartadas)::int as piezas
        from public.pedido_items pi
       where pi.pedido_id = new.id and pi.piezas_apartadas > 0 and pi.variante_id is not null
       group by pi.variante_id
       order by pi.variante_id
    loop
      update public.inventario
         set stock_reservado = greatest(0, stock_reservado - r.piezas), actualizado_en = now()
       where variante_id = r.variante_id;
    end loop;
    update public.pedido_items set piezas_apartadas = 0
     where pedido_id = new.id and piezas_apartadas > 0;
  end if;
  return null;
end;
$$;
revoke all on function public._pedidos_libera_apartados() from public, anon, authenticated, service_role;
drop trigger if exists trg_pedidos_libera_apartados on public.pedidos;
create trigger trg_pedidos_libera_apartados
  after update of estado on public.pedidos
  for each row execute function public._pedidos_libera_apartados();

-- Trigger 10 (§1.7). SECURITY INVOKER a propósito: miran current_user. Dentro
-- de una RPC SECURITY DEFINER current_user es postgres y el webhook entra como
-- service_role: ninguno se ve afectado.
create or replace function public._pedidos_escritura_directa()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_paso   text;
  v_activo boolean;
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
      return new;
    end if;
    if new.metodo_pago = 'contra_entrega'
       and v_paso = any (array['pagado>entregado', 'en_preparacion>entregado']) then
      return new;
    end if;
    -- Compatibilidad con el formulario viejo de guía (acciones-envios.ts:148-155),
    -- solo con la tienda apagada; la quita 0037. El personal lee configuracion por RLS.
    select coalesce((c.valor ->> 'activo')::boolean, false) into v_activo
      from public.configuracion c where c.clave = 'pedido_confiable';
    if v_paso = 'en_reparto>enviado' and not coalesce(v_activo, false) then
      return new;
    end if;
    raise exception 'TRANSICION_SOLO_POR_RPC';
  end if;
  return new;
end;
$$;
revoke all on function public._pedidos_escritura_directa() from public, anon, authenticated, service_role;
drop trigger if exists trg_pedidos_escritura_directa on public.pedidos;
create trigger trg_pedidos_escritura_directa
  before update on public.pedidos
  for each row execute function public._pedidos_escritura_directa();

-- El alta de variantes inserta inventario (acciones-productos.ts) y el editor
-- cambia stock_actual con ajustar_inventario: solo stock_reservado queda fuera.
create or replace function public._inventario_reservado_directo()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') and new.stock_reservado is distinct from old.stock_reservado then
    raise exception 'TRANSICION_SOLO_POR_RPC';
  end if;
  return new;
end;
$$;
revoke all on function public._inventario_reservado_directo() from public, anon, authenticated, service_role;
drop trigger if exists trg_inventario_reservado_directo on public.inventario;
create trigger trg_inventario_reservado_directo
  before update on public.inventario
  for each row execute function public._inventario_reservado_directo();

-- La clienta solo edita nombre y teléfono (cuenta/_componentes/acciones-datos.ts:34).
create or replace function public._clientes_identidad()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon')
     and (new.auth_user_id is distinct from old.auth_user_id or new.email is distinct from old.email) then
    raise exception 'TRANSICION_SOLO_POR_RPC';
  end if;
  return new;
end;
$$;
revoke all on function public._clientes_identidad() from public, anon, authenticated, service_role;
drop trigger if exists trg_clientes_identidad on public.clientes;
create trigger trg_clientes_identidad
  before update on public.clientes
  for each row execute function public._clientes_identidad();

-- Trigger 6: bitácora (0017) en las tablas nuevas o que ahora cambian solas, y
-- registros que nunca se borran.
drop trigger if exists trg_audit_comprobantes on public.comprobantes;
create trigger trg_audit_comprobantes after insert or update or delete on public.comprobantes
  for each row execute function public.audit_pedido();
drop trigger if exists trg_audit_compensaciones on public.compensaciones;
create trigger trg_audit_compensaciones after insert or update or delete on public.compensaciones
  for each row execute function public.audit_pedido();
drop trigger if exists trg_audit_pedido_items on public.pedido_items;
create trigger trg_audit_pedido_items after insert or update or delete on public.pedido_items
  for each row execute function public.audit_pedido();
drop trigger if exists trg_audit_devoluciones on public.devoluciones;
create trigger trg_audit_devoluciones after insert or update or delete on public.devoluciones
  for each row execute function public.audit_pedido();
drop trigger if exists trg_impedir_borrado_compensaciones on public.compensaciones;
create trigger trg_impedir_borrado_compensaciones before delete on public.compensaciones
  for each row execute function public.impedir_borrado();
drop trigger if exists trg_impedir_borrado_devoluciones on public.devoluciones;
create trigger trg_impedir_borrado_devoluciones before delete on public.devoluciones
  for each row execute function public.impedir_borrado();

-- <<< 0036 §A





-- >>> 0036 §B pedido y pago (3b)
-- ── B1 · crear_pedido (spec §3.3.1 a–j, A.3, A.5; mapa §2.3) ────────────────
-- Copia literal de 0034:88-262 con bloques «-- 0036». Conserva
-- search_path = public (§3.1). La fase 5 la redefine encima (mapa §2.4).
create or replace function public.crear_pedido(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(trim(coalesce(payload->>'email','')));
  v_nombre text := trim(coalesce(payload->>'nombre',''));
  v_telefono text := nullif(trim(coalesce(payload->>'telefono','')),'');
  v_direccion jsonb := payload->'direccion';
  v_items jsonb := payload->'items';
  v_paqueteria paqueteria; v_metodo metodo_pago; v_item jsonb;
  v_variante_id uuid; v_cantidad int; v_precio numeric; v_prod record;
  v_item_total numeric; v_anticipo numeric; v_saldo numeric;
  v_subtotal numeric := 0; v_saldo_total numeric := 0; v_envio numeric := 0;
  v_total numeric := 0; v_a_pagar numeric := 0; v_tiene_preventa boolean := false;
  v_umbral numeric; v_numero text; v_pedido_id uuid; v_estado estado_pedido;
  -- 0036 (b): con service_role el uid lo manda el servidor (sesión verificada
  -- con auth.getUser()); con anon o authenticated, el de la propia sesión.
  v_uid uuid := case when auth.role() = 'service_role'
                     then nullif(payload->>'auth_uid','')::uuid
                     else auth.uid() end;
  v_cliente_id uuid; v_puntos int;
  v_usar_saldo boolean := coalesce((payload->>'usar_saldo')::boolean, false);
  v_saldo_aplicado numeric := 0; r_saldo record;
  v_cp text := trim(coalesce(v_direccion->>'cp',''));
  v_stock_actual int; v_stock_reservado int;
  v_codigo_cupon text; v_cupon cupones%rowtype; v_descuento numeric := 0; v_cupon_id uuid;
  v_piezas_total int := 0; v_sin_pago int; v_abiertos int; v_vistas uuid[] := '{}';
  -- 0036
  v_hoy date := (now() at time zone 'America/Mexico_City')::date;
  v_minimo numeric;
  v_activo boolean := coalesce((public._config('pedido_confiable')->>'activo')::boolean, false);
  v_regla text := public._config('preventa_no_liquidada') #>> '{}';
  v_pena_tope text := public._config('plazos')->>'pena_preventa_tope';
  v_version text;
  v_acepta_terminos boolean := coalesce((payload->>'acepta_terminos')::boolean, false);
  v_acepta_pena boolean := coalesce((payload->>'acepta_pena_preventa')::boolean, false);
  v_pago_id uuid; v_vence timestamptz; v_token text;
begin
  -- 0036 (j): los avisos de creación son específicos; el genérico por cambio
  -- de estado (3f) no se dispara en esta transacción.
  perform set_config('saskesita.aviso_especifico', 'on', true);

  -- 0036 (c): mismo patrón que REGEX_CORREO (src/lib/validacion.ts:13).
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'EMAIL_INVALIDO'; end if;
  if v_nombre = '' then raise exception 'NOMBRE_REQUERIDO'; end if;
  if v_items is null or jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then raise exception 'CARRITO_VACIO'; end if;
  if jsonb_array_length(v_items) > 20 then raise exception 'LIMITE_PIEZAS_EXCEDIDO'; end if;
  -- 0036 (a): cada variante_id debe ser un uuid antes de ordenar por él.
  if exists (select 1 from jsonb_array_elements(v_items) x
              where coalesce(x.value->>'variante_id', '')
                    !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    raise exception 'VARIANTE_INEXISTENTE';
  end if;
  if not public.consumir_rate_limit('pedido:' || v_email, 10, 600) then
    raise exception 'DEMASIADOS_INTENTOS';
  end if;
  begin v_paqueteria := (payload->>'paqueteria')::paqueteria; exception when others then raise exception 'PAQUETERIA_INVALIDA'; end;
  begin v_metodo := (payload->>'metodo_pago')::metodo_pago; exception when others then raise exception 'METODO_INVALIDO'; end;
  -- 0036 (f): Mercado Pago solo con su bandera (cierra T3; mapa §2.3). El
  -- SPEI automático no está implementado.
  if v_metodo = 'spei_auto'
     or (v_metodo = 'mercadopago'
         and not coalesce((public._config('mercadopago')->>'activo')::boolean, false)) then
    raise exception 'METODO_NO_DISPONIBLE';
  end if;
  if v_direccion is null or coalesce(v_direccion->>'calle','') = '' or coalesce(v_direccion->>'ciudad','') = '' or coalesce(v_direccion->>'cp','') = '' then raise exception 'DIRECCION_REQUERIDA'; end if;
  if coalesce(v_direccion->>'nombre_destinatario','') = '' then v_direccion := jsonb_set(v_direccion, '{nombre_destinatario}', to_jsonb(v_nombre)); end if;

  if v_metodo = 'contra_entrega' and v_cp !~ '^39[3-9]\d{2}$' then
    raise exception 'CONTRA_ENTREGA_FUERA_ZONA';
  end if;

  if v_uid is not null then select id into v_cliente_id from clientes where auth_user_id = v_uid limit 1; end if;

  -- 0036 (e): topes por correo o teléfono, por estado (COH-39).
  -- consumir_rate_limit (arriba) va ANTES de este count: serializa las llamadas con el mismo correo. No moverlo.
  select count(*) filter (where p.estado = 'pendiente_pago'), count(*)
    into v_sin_pago, v_abiertos
    from pedidos p
   where p.estado in ('pendiente_pago','por_validar','preventa_anticipo')
     and (lower(p.email) = v_email
          or (v_telefono is not null and p.telefono = v_telefono));
  if v_sin_pago >= 3 then raise exception 'DEMASIADOS_PEDIDOS_SIN_PAGO'; end if;
  if v_abiertos >= 6 then raise exception 'DEMASIADOS_PEDIDOS_ABIERTOS'; end if;

  -- 0036 (f2): la versión vigente sale de la BD, nunca del payload (A.3).
  select tv.version into v_version from terminos_versiones tv
   order by tv.publicado_en desc, string_to_array(tv.version, '.')::int[] desc limit 1;

  v_numero := 'SK-' || lpad(nextval('pedido_numero_seq')::text, 5, '0');
  insert into pedidos(numero, cliente_id, es_invitado, email, telefono, estado, subtotal, envio_costo, total, metodo_pago, paqueteria, direccion_envio,
                      regla_no_liquidada, pena_tope, version_terminos)
  values (v_numero, v_cliente_id, v_cliente_id is null, v_email, v_telefono, 'pendiente_pago', 0, 0, 0, v_metodo, v_paqueteria, v_direccion,
          v_regla, v_pena_tope, v_version)
  returning id into v_pedido_id;

  -- 0036 (a): renglones en orden de variante_id (orden de locks del inventario, §3.1).
  -- fase 5: bloquear aquí los productos de preventa por id asc, antes del inventario.
  for v_item in select x.value from jsonb_array_elements(v_items) x order by (x.value->>'variante_id')::uuid
  loop
    v_variante_id := (v_item->>'variante_id')::uuid;
    if v_variante_id = any(v_vistas) then raise exception 'VARIANTE_DUPLICADA'; end if;
    v_vistas := v_vistas || v_variante_id;
    v_cantidad := greatest(1, coalesce((v_item->>'cantidad')::int, 1));
    if v_cantidad > 99 then raise exception 'CANTIDAD_EXCEDIDA'; end if;
    v_piezas_total := v_piezas_total + v_cantidad;
    if v_piezas_total > 20 then raise exception 'LIMITE_PIEZAS_EXCEDIDO'; end if;
    select p.nombre as nombre, p.precio_base as precio_base, p.es_preventa as es_preventa, p.anticipo_pct as anticipo_pct,
           p.anticipo_minimo_monto as anticipo_minimo_monto, p.fecha_estimada_llegada as fecha_estimada_llegada, p.estado as estado,
           v.precio_override as precio_override, v.talla as talla, v.color as color, v.detalles_empaque as detalles_empaque,
           coalesce(i.stock_actual, 0) as stock
    into v_prod from variantes v join productos p on p.id = v.producto_id left join inventario i on i.variante_id = v.id
    where v.id = v_variante_id and v.activo = true;
    if not found then raise exception 'VARIANTE_INEXISTENTE'; end if;
    if v_prod.estado <> 'activo' then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;
    v_precio := coalesce(v_prod.precio_override, v_prod.precio_base);

    if not v_prod.es_preventa then
      select stock_actual, stock_reservado
        into v_stock_actual, v_stock_reservado
        from inventario where variante_id = v_variante_id
        for update;
      if not found then raise exception 'SIN_STOCK'; end if;
      if (v_stock_actual - v_stock_reservado) < v_cantidad then raise exception 'SIN_STOCK'; end if;
      update inventario
        set stock_reservado = stock_reservado + v_cantidad, actualizado_en = now()
        where variante_id = v_variante_id;
    end if;

    v_item_total := v_precio * v_cantidad; v_subtotal := v_subtotal + v_item_total;
    if v_prod.es_preventa then
      v_tiene_preventa := true;
      -- 0036 (d): ninguna preventa sin fecha estimada (A.5, RL-14).
      if v_prod.fecha_estimada_llegada is null then raise exception 'PREVENTA_SIN_FECHA'; end if;
      v_minimo := case when v_prod.anticipo_minimo_monto is not null
                       then least(round(v_prod.anticipo_minimo_monto * v_cantidad, 2), v_item_total)
                       else round(v_item_total * coalesce(v_prod.anticipo_pct, 100) / 100.0, 2) end;
      -- 0036 (d): el anticipo viaja en pesos con centavos; null = el mínimo (§9.1).
      if jsonb_typeof(coalesce(v_item->'anticipo', 'null'::jsonb)) = 'null' then
        v_anticipo := v_minimo;
      elsif jsonb_typeof(v_item->'anticipo') <> 'number' then
        raise exception 'ANTICIPO_INVALIDO';
      else
        v_anticipo := (v_item->>'anticipo')::numeric;
        if v_anticipo <> round(v_anticipo, 2) then raise exception 'ANTICIPO_INVALIDO'; end if;
        if v_anticipo < v_minimo or v_anticipo > v_item_total then raise exception 'ANTICIPO_FUERA_DE_RANGO'; end if;
      end if;
      v_saldo := v_item_total - v_anticipo;
    else v_anticipo := v_item_total; v_saldo := 0; v_minimo := null; end if;
    v_saldo_total := v_saldo_total + v_saldo;
    insert into pedido_items(pedido_id, variante_id, producto_nombre, variante_desc, precio_unitario, cantidad, es_preventa, anticipo_monto, saldo_monto,
                             anticipo_minimo, detalles_empaque, llegada_prometida)
    values (v_pedido_id, v_variante_id, v_prod.nombre, nullif(concat_ws(' · ', v_prod.talla, v_prod.color), ''), v_precio, v_cantidad, v_prod.es_preventa, v_anticipo, v_saldo,
            -- 0036 (d): llegada prometida = fin del mes estimado, nunca antes de hoy (COH-16).
            v_minimo, v_prod.detalles_empaque,
            case when v_prod.es_preventa then greatest(public._fin_de_mes(v_prod.fecha_estimada_llegada), v_hoy) end);
  end loop;

  if v_tiene_preventa and v_metodo = 'contra_entrega' then
    raise exception 'PREVENTA_SIN_CONTRA_ENTREGA';
  end if;

  v_codigo_cupon := upper(nullif(btrim(coalesce(payload->>'cupon','')), ''));
  if v_codigo_cupon is not null then
    if v_tiene_preventa then raise exception 'CUPON_NO_APLICA_PREVENTA'; end if;
    select * into v_cupon from cupones where upper(codigo) = v_codigo_cupon for update;
    if not found or not v_cupon.activo then raise exception 'CUPON_INVALIDO'; end if;
    if v_cupon.expira_en is not null and v_cupon.expira_en < current_date then raise exception 'CUPON_EXPIRADO'; end if;
    if v_cupon.usos_maximos is not null and v_cupon.usos_actuales >= v_cupon.usos_maximos then raise exception 'CUPON_AGOTADO'; end if;
    if v_subtotal < coalesce(v_cupon.minimo_compra, 0) then raise exception 'CUPON_MINIMO_NO_ALCANZADO'; end if;
    if v_cupon.tipo = 'porcentaje' then
      v_descuento := round(v_subtotal * coalesce(v_cupon.valor, 0) / 100.0, 2);
    else
      v_descuento := least(coalesce(v_cupon.valor, 0), v_subtotal);
    end if;
    update cupones set usos_actuales = usos_actuales + 1 where id = v_cupon.id;
    v_cupon_id := v_cupon.id;
  end if;

  -- 0036 (A.5, decisión 8): tarifa por piezas de todo el pedido; el umbral de
  -- envío gratis sigue igual y la contra entrega en Acapulco no paga envío.
  select (valor->>'monto')::numeric into v_umbral from configuracion where clave = 'umbral_envio_gratis';
  -- _tarifa_envio devuelve null si la paquetería no tiene tarifa: 0, como 0034.
  v_envio := coalesce(public._tarifa_envio(v_paqueteria, v_piezas_total), 0);
  if v_subtotal >= coalesce(v_umbral, 1e12) or v_metodo = 'contra_entrega' then v_envio := 0; end if;
  v_total := v_subtotal - v_descuento + v_envio; v_a_pagar := v_total - v_saldo_total;
  -- 0036 (f): toda compra nace esperando su pago (T1; la transferencia ya no
  -- nace en por_validar, 0034:220).
  v_estado := 'pendiente_pago';

  -- 0036 (f2): con la tienda activa, casillas de términos y de la pena (A.3).
  if v_activo and not v_acepta_terminos then raise exception 'FALTA_ACEPTAR_TERMINOS'; end if;
  if v_activo and v_regla = 'retener' and v_saldo_total > 0 and not v_acepta_pena then
    raise exception 'FALTA_ACEPTAR_PENA_PREVENTA';
  end if;

  if v_cliente_id is not null and v_usar_saldo and v_a_pagar > 0 then
    -- 0036 (A.5, decisión 5): solo saldo vigente, primero el que vence antes.
    for r_saldo in select id, monto from saldos_a_favor
        where cliente_id = v_cliente_id and estado = 'disponible'
          and (expira_en is null or expira_en >= v_hoy)
        order by expira_en nulls last, creado_en, id
        for update
    loop
      exit when v_saldo_aplicado >= v_a_pagar;
      if r_saldo.monto <= (v_a_pagar - v_saldo_aplicado) then
        update saldos_a_favor set estado = 'usado' where id = r_saldo.id;
        v_saldo_aplicado := v_saldo_aplicado + r_saldo.monto;
      else
        update saldos_a_favor set monto = monto - (v_a_pagar - v_saldo_aplicado) where id = r_saldo.id;
        v_saldo_aplicado := v_a_pagar;
      end if;
    end loop;
    v_a_pagar := v_a_pagar - v_saldo_aplicado;
  end if;

  update pedidos set subtotal = v_subtotal, envio_costo = v_envio, total = v_total, estado = v_estado,
    descuento = v_descuento, cupon_id = v_cupon_id, saldo_aplicado = v_saldo_aplicado,
    -- 0036 (f2): en la ventana de compatibilidad (tienda apagada) quedan null.
    acepto_terminos_en = case when v_activo and v_acepta_terminos then now() end,
    acepto_pena_preventa_en = case when v_activo and v_acepta_pena and v_saldo_total > 0 then now() end
    where id = v_pedido_id;

  -- 0036 (g): el plazo vive en el pago y se copia de `plazos` al crearlo.
  v_vence := case v_metodo
    when 'transferencia_manual' then now() + make_interval(hours => public._plazo('transferencia_horas')::int)
    when 'contra_entrega' then public._vence_contra_entrega(now())
    when 'mercadopago' then now() + make_interval(hours => public._plazo('mercadopago_horas')::int)
  end;
  insert into pagos(pedido_id, tipo, monto, estado, concepto, vence_en)
  values (v_pedido_id, v_metodo, v_a_pagar, 'pendiente',
          case when v_tiene_preventa then 'anticipo' else 'completo' end, v_vence)
  returning id into v_pago_id;

  -- 0036 (h): el saldo a favor cubrió todo → aprobado al crearse (T2).
  if v_a_pagar = 0 then
    perform public._aprobar_pago_sin_monto(v_pago_id);
    select estado into v_estado from pedidos where id = v_pedido_id;
  end if;

  -- 0036 (i): token del enlace privado (30 días; solo se guarda su hash).
  v_token := public._emitir_acceso(v_pedido_id, 'checkout');

  -- 0036 (j): avisos de creación (§7; caducan a las 24 h).
  perform public._encolar_aviso(v_pedido_id, 'pedido_recibido', 'clienta', '{}'::jsonb,
                                'creado:' || v_pedido_id, now() + interval '24 hours');
  perform public._encolar_aviso(v_pedido_id, 'tienda_pedido_nuevo', 'tienda', '{}'::jsonb,
                                'tienda_creado:' || v_pedido_id, now() + interval '24 hours');

  if v_cliente_id is not null then v_puntos := floor(v_subtotal / 100); end if;

  return jsonb_build_object('numero', v_numero, 'estado', v_estado, 'subtotal', v_subtotal, 'envio', v_envio, 'total', v_total,
    'descuento', v_descuento, 'cupon', v_codigo_cupon,
    'a_pagar_hoy', v_a_pagar, 'saldo_posterior', v_saldo_total, 'saldo_aplicado', v_saldo_aplicado,
    'metodo_pago', v_metodo, 'tiene_preventa', v_tiene_preventa, 'puntos_por_ganar', coalesce(v_puntos, 0),
    -- 0036
    'token', v_token, 'pago_vence_en', v_vence, 'version_terminos', v_version, 'envio_piezas', v_piezas_total);
end;
$$;
revoke all on function public.crear_pedido(jsonb) from public, anon, authenticated;
-- anon y authenticated solo hasta la activación (0036_activar, 3k).
grant execute on function public.crear_pedido(jsonb) to anon, authenticated, service_role;

-- ── B2 · Vistas de revisión (spec §2.1 «Vistas»; las lee 3i) ────────────────
-- security_invoker: cada lectora ve lo que su RLS le deja; además se filtran
-- por rol, para que almacén y las clientas vean 0 filas.
drop view if exists public.v_pagos_tardios;
drop view if exists public.v_revisiones_por_revisar;
drop view if exists public.v_rondas_abiertas;
drop view if exists public.v_pagos_esperando;

-- Base (enmienda de 3b): una fila por pago de transferencia pendiente con
-- ronda abierta, en cualquier pedido.
create view public.v_rondas_abiertas with (security_invoker = on) as
select pg.id as pago_id,
       pe.id as pedido_id, pe.numero, pe.email, pe.telefono,
       pe.direccion_envio->>'nombre_destinatario' as destinatario,
       pe.es_invitado, pe.estado as pedido_estado, pe.total,
       pe.cancelado_origen, pe.cancelado_en, pe.motivo_cancelacion,
       pg.concepto, pg.monto, pg.vence_en, pg.cerrado_en,
       r.ronda, r.comprobantes, r.ronda_desde, now() - r.ronda_desde as antiguedad, r.adjunto_panel,
       (select count(distinct c2.ronda)::int
          from public.comprobantes c2
         where c2.pago_id = pg.id and c2.estado_revision = 'rechazado'
           and coalesce(c2.tipo_rechazo, 'otro') <> 'monto_incompleto') as rondas_rechazadas,
       exists (select 1
                 from public.comprobantes c3
                 join public.comprobantes o on o.sha256 = c3.sha256 and o.id <> c3.id
                 join public.pagos op on op.id = o.pago_id
                where c3.pago_id = pg.id and c3.estado_revision = 'en_revision'
                  and op.pedido_id <> pe.id) as mismo_sha_otro_pedido
  from public.pagos pg
  join public.pedidos pe on pe.id = pg.pedido_id
  join lateral (
    select max(c.ronda) as ronda,
           jsonb_agg(jsonb_build_object('id', c.id, 'subido_en', c.subido_en, 'origen', c.origen,
                                        'mime', c.mime, 'archivo_url', c.archivo_url, 'nota', c.nota)
                     order by c.subido_en) as comprobantes,
           min(c.subido_en) as ronda_desde,
           bool_or(c.origen = 'panel') as adjunto_panel
      from public.comprobantes c
     where c.pago_id = pg.id and c.estado_revision = 'en_revision'
  ) r on r.ronda is not null
 where pg.estado = 'pendiente'
   and pg.tipo = 'transferencia_manual'
   and public.es_personal('{administradora,auxiliar}');

create view public.v_revisiones_por_revisar with (security_invoker = on) as
select r.* from public.v_rondas_abiertas r where r.pedido_estado <> 'cancelado';

-- Tardíos: toda ronda abierta en un pedido cancelado. La ventana de tardio_dias
-- (A.2) la impone el trigger de subida; aquí NO se vuelve a medir, para que un
-- pago ya recibido no desaparezca del panel a los 8 días (A.5: «Registrar el
-- pago y compensar»). Desvío del cuerpo §2.1, que decía `cancelado_en ≥ now() −
-- tardio_dias`. `fuera_de_ventana` deja a 3i deshabilitar «Reactivar» (la
-- guarda de aprobar_revision 'surtir' solo mide la ventana en esa rama); lee
-- configuracion porque _plazo no es ejecutable por el invoker.
create view public.v_pagos_tardios with (security_invoker = on) as
select r.*, (r.cancelado_origen = 'clienta') as la_clienta_cancelo,
       (r.cancelado_en < now() - make_interval(days => (
          select (cf.valor->>'tardio_dias')::int
            from public.configuracion cf where cf.clave = 'plazos'))) as fuera_de_ventana
  from public.v_rondas_abiertas r
 where r.pedido_estado = 'cancelado';

-- Esperando pago: pendientes, sin cerrar y sin ronda abierta (incluye el saldo
-- «esperando aviso», con vence_en nulo).
create view public.v_pagos_esperando with (security_invoker = on) as
select pg.id as pago_id,
       pe.id as pedido_id, pe.numero, pe.email, pe.telefono,
       pe.direccion_envio->>'nombre_destinatario' as destinatario,
       pe.es_invitado, pe.estado as pedido_estado, pe.total, pe.metodo_pago,
       pg.tipo, pg.concepto, pg.monto, pg.vence_en, pg.recordatorio_en,
       (pg.vence_en is null) as esperando_aviso,
       (select c.motivo_rechazo
          from public.comprobantes c
         where c.pago_id = pg.id and c.estado_revision = 'rechazado'
         order by c.revisado_en desc nulls last
         limit 1) as ultimo_rechazo,
       (select count(distinct c2.ronda)::int
          from public.comprobantes c2
         where c2.pago_id = pg.id and c2.estado_revision = 'rechazado'
           and coalesce(c2.tipo_rechazo, 'otro') <> 'monto_incompleto') as rondas_rechazadas
  from public.pagos pg
  join public.pedidos pe on pe.id = pg.pedido_id
 where pg.estado = 'pendiente'
   and pg.cerrado_en is null
   and ((pe.estado = 'pendiente_pago' and pg.concepto in ('completo', 'anticipo'))
        or (pe.estado = 'preventa_anticipo' and pg.concepto in ('saldo', 'envio_extra')))
   and not exists (select 1 from public.comprobantes c
                    where c.pago_id = pg.id and c.estado_revision = 'en_revision')
   and public.es_personal('{administradora,auxiliar}');

revoke all on public.v_rondas_abiertas, public.v_revisiones_por_revisar,
              public.v_pagos_tardios, public.v_pagos_esperando
  from public, anon, authenticated;
grant select on public.v_rondas_abiertas, public.v_revisiones_por_revisar,
                public.v_pagos_tardios, public.v_pagos_esperando
  to authenticated;

-- ── B3 · Rechazar y cerrar una ronda (spec §1.3, §3.6; A.5) ─────────────────
create or replace function public.rechazar_revision(
  p_pago_id uuid,
  p_comprobante_ids uuid[],
  p_motivo text,
  p_tipo text default 'otro',
  p_faltante numeric default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago      record;
  v_estado    public.estado_pedido;
  v_ronda     uuid[];
  v_num       smallint;
  v_motivo    text := btrim(coalesce(p_motivo, ''));
  v_faltante  numeric := case when p_tipo = 'monto_incompleto' then round(p_faltante, 2) end;
  v_vence     timestamptz;
  v_restantes int;
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;
  if char_length(v_motivo) not between 5 and 500
     or p_tipo is null or p_tipo not in ('otro', 'monto_incompleto')
     or (p_tipo = 'monto_incompleto' and coalesce(p_faltante, 0) <= 0) then
    raise exception 'MOTIVO_INVALIDO';
  end if;

  -- Locks (§3.1): pago → pedido → comprobantes.
  select id, pedido_id, tipo, concepto, estado, vence_en into v_pago
    from public.pagos where id = p_pago_id for update;
  if not found then raise exception 'PAGO_INEXISTENTE'; end if;
  if v_pago.tipo <> 'transferencia_manual' then raise exception 'METODO_NO_VALIDABLE_MANUALMENTE'; end if;
  select estado into v_estado from public.pedidos where id = v_pago.pedido_id for update;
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

  select max(ronda) into v_num from public.comprobantes where id = any(v_ronda);
  update public.comprobantes
     set estado_revision = 'rechazado', motivo_rechazo = v_motivo, tipo_rechazo = p_tipo,
         faltante = v_faltante, revisado_por = auth.uid(), revisado_en = now()
   where id = any(v_ronda);

  v_vence := v_pago.vence_en;
  if v_estado <> 'cancelado' then
    -- Plazo nuevo de al menos 48 h (§6); el recordatorio se rearma solo si
    -- queda ventana para él más 12 h.
    v_vence := greatest(coalesce(v_pago.vence_en, now()),
                        now() + make_interval(hours => public._plazo('reintento_horas')::int));
    update public.pagos
       set vence_en = v_vence,
           recordatorio_en = case
             when v_vence - now() > make_interval(hours => public._plazo('recordatorio_horas_antes')::int + 12)
               then null else recordatorio_en end
     where id = p_pago_id;
    if v_estado = 'por_validar' then
      perform set_config('saskesita.aviso_especifico', 'on', true);
      update public.pedidos
         set estado = case when v_pago.concepto = 'saldo' then 'preventa_anticipo'::public.estado_pedido
                           else 'pendiente_pago'::public.estado_pedido end
       where id = v_pago.pedido_id;
      perform set_config('saskesita.aviso_especifico', 'off', true);
    end if;
  end if;

  -- Tope de 3 rondas rechazadas; las de monto incompleto no cuentan (A.5).
  select greatest(0, public._plazo('max_rechazos')::int - count(distinct ronda)::int) into v_restantes
    from public.comprobantes
   where pago_id = p_pago_id and estado_revision = 'rechazado'
     and coalesce(tipo_rechazo, 'otro') <> 'monto_incompleto';

  perform public._encolar_aviso(v_pago.pedido_id, 'comprobante_rechazado', 'clienta',
    jsonb_strip_nulls(jsonb_build_object('pago_id', p_pago_id, 'motivo', v_motivo, 'vence_en', v_vence,
                                         'intentos_restantes', v_restantes, 'faltante', v_faltante)),
    'rech:' || p_pago_id || ':' || v_num, now() + interval '48 hours');

  return jsonb_build_object('ok', true, 'vence_en', v_vence, 'intentos_restantes', v_restantes);
end;
$$;
revoke all on function public.rechazar_revision(uuid, uuid[], text, text, numeric) from public, anon, authenticated;
grant execute on function public.rechazar_revision(uuid, uuid[], text, text, numeric) to authenticated;

-- Solo para casos SIN dinero recibido (A.5): un pago real va por
-- aprobar_revision(…, 'registrar_y_compensar').
create or replace function public.cerrar_revision_sin_aviso(p_pago_id uuid, p_motivo text, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago   record;
  v_estado public.estado_pedido;
  v_ronda  uuid[];
  v_nota   text := btrim(coalesce(p_nota, ''));
begin
  if not public.es_personal('{administradora}') then raise exception 'ROL_INSUFICIENTE'; end if;
  if p_motivo is null
     or p_motivo not in ('no_corresponde', 'duplicado', 'sin_deposito_en_estado_de_cuenta')
     or char_length(v_nota) not between 5 and 500 then
    raise exception 'MOTIVO_INVALIDO';
  end if;

  select id, pedido_id, tipo, concepto, estado into v_pago
    from public.pagos where id = p_pago_id for update;
  if not found then raise exception 'PAGO_INEXISTENTE'; end if;
  if v_pago.tipo <> 'transferencia_manual' then raise exception 'METODO_NO_VALIDABLE_MANUALMENTE'; end if;
  select estado into v_estado from public.pedidos where id = v_pago.pedido_id for update;
  select coalesce(array_agg(c.id order by c.id), '{}') into v_ronda
    from (select id from public.comprobantes
           where pago_id = p_pago_id and estado_revision = 'en_revision'
           order by id for update) c;
  if cardinality(v_ronda) = 0 or v_pago.estado <> 'pendiente' then
    return jsonb_build_object('ok', false, 'ya_revisado', true);
  end if;

  -- La bitácora de comprobantes (3a) guarda quién y cuándo; el motivo queda en la fila.
  update public.comprobantes
     set estado_revision = 'archivado', motivo_rechazo = p_motivo || ' · ' || v_nota,
         revisado_por = auth.uid(), revisado_en = now()
   where id = any(v_ronda);

  -- I1: sin ronda abierta, el pedido deja de estar en por_validar.
  if v_estado = 'por_validar' then
    perform set_config('saskesita.aviso_especifico', 'on', true);
    update public.pedidos
       set estado = case when v_pago.concepto = 'saldo' then 'preventa_anticipo'::public.estado_pedido
                         else 'pendiente_pago'::public.estado_pedido end
     where id = v_pago.pedido_id;
    perform set_config('saskesita.aviso_especifico', 'off', true);
  end if;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.cerrar_revision_sin_aviso(uuid, text, text) from public, anon, authenticated;
grant execute on function public.cerrar_revision_sin_aviso(uuid, text, text) to authenticated;

-- ── B4 · liberar_reservas_vencidas (spec §3.3.2, §6; A.6; mapa §2.3) ────────
-- Parte de la 0035 (fix/vencimiento-48h), no de la 0034. Cambia: el plazo vive
-- en el pago (vence_en), la ronda abierta se mira por estado_revision, Mercado
-- Pago vence a las 24 h, se bloquea el pago pendiente con SKIP LOCKED (A.6),
-- cada pedido va en su propio bloque y se encola cancelado_plazo.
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
begin
  for r_pedido in
    select p.id, p.metodo_pago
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
                              and coalesce(pg.vence_en, p.creado_en + make_interval(hours => v_horas_t)) < now())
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
      -- comprobante, una aprobación o una extensión después de la búsqueda.
      if exists (select 1 from public.pagos
                  where pedido_id = r_pedido.id and estado = 'aprobado')
         or exists (select 1
                      from public.comprobantes c
                      join public.pagos pg on pg.id = c.pago_id
                     where pg.pedido_id = r_pedido.id and pg.estado = 'pendiente'
                       and pg.tipo = 'transferencia_manual'
                       and c.estado_revision = 'en_revision')
         or exists (select 1 from public.pagos
                     where pedido_id = r_pedido.id and estado = 'pendiente'
                       and vence_en >= now()) then
        continue;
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
               else 'Venció el plazo de 48 h para subir el comprobante'
             end,
             cancelado_en = now()
       where id = r_pedido.id;
      perform set_config('saskesita.aviso_especifico', 'off', true);

      -- Mercado Pago no tiene pago tardío por comprobante: sin tardio_hasta.
      perform public._encolar_aviso(r_pedido.id, 'cancelado_plazo', 'clienta',
        jsonb_strip_nulls(jsonb_build_object('tardio_hasta',
          case when r_pedido.metodo_pago <> 'mercadopago'
               then now() + make_interval(days => public._plazo('tardio_dias')::int) end)),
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

-- ── B5 · Trigger 13: puntos al pagar (spec §2.1, 13) ────────────────────────
-- Copia de 0031 con bloques «-- 0036». El trigger trg_puntos_segun_estado_pedido
-- no cambia: solo su función.
create or replace function public.puntos_segun_estado_pedido()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_neto   int;
  v_puntos int;
  v_base   numeric;
begin
  if new.cliente_id is null or new.estado is not distinct from old.estado then
    return new;
  end if;

  select coalesce(sum(delta), 0)::int into v_neto
    from public.movimientos_puntos
   where pedido_id = new.id;

  -- 0036: otorga desde cualquier estado (también la reactivación desde
  -- cancelado), con el neto en 0 y sin pagos pendientes con monto.
  if new.estado in ('pagado', 'en_preparacion', 'enviado', 'en_reparto', 'entregado')
     and v_neto = 0
     and not exists (select 1 from public.pagos pg
                      where pg.pedido_id = new.id and pg.estado = 'pendiente'
                        and pg.monto > 0 and pg.cerrado_en is null) then
    -- 0036: los renglones cancelados no suman.
    select new.subtotal - coalesce(sum(i.precio_unitario * i.cantidad), 0) into v_base
      from public.pedido_items i
     where i.pedido_id = new.id and i.cancelado_en is not null;
    v_puntos := floor(greatest(v_base, 0) / 100);
    if v_puntos > 0 then
      insert into public.cuenta_puntos as cp (cliente_id, puntos)
        values (new.cliente_id, v_puntos)
        on conflict (cliente_id) do update
          set puntos = cp.puntos + excluded.puntos,
              actualizado_en = now();
      insert into public.movimientos_puntos(cliente_id, delta, motivo, pedido_id)
        values (new.cliente_id, v_puntos, 'Compra ' || new.numero, new.id);
    end if;

  elsif new.estado = 'cancelado' and v_neto > 0 then
    update public.cuenta_puntos
       set puntos = puntos - v_neto, actualizado_en = now()
     where cliente_id = new.cliente_id;
    insert into public.movimientos_puntos(cliente_id, delta, motivo, pedido_id)
      values (new.cliente_id, -v_neto, 'Cancelación ' || new.numero, new.id);
  end if;

  return new;
end;
$$;
-- Un trigger no revisa EXECUTE: nadie necesita invocarla directo (como los helpers de 3a).
revoke all on function public.puntos_segun_estado_pedido() from public, anon, authenticated, service_role;

-- ── B6 · Caída total y cancelación desde el panel (spec §3.6; A.1.3; A.5) ────
-- Ofertas de retraso vivas (propuesta o esperando_eleccion) que cubren esos renglones → sin_efecto
-- (§1.5). Los otros renglones que cubría la oferta regresan al detector. Misma firma y cuerpo que
-- la de 3d (que la redefine igual): aquí la necesita la caída total.
create or replace function public._ofertas_retraso_sin_efecto(p_item_ids uuid[], p_motivo text default null)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  select array_agg(distinct c.id) into v_ids
    from public.compensaciones c
    join public.compensacion_renglones cr on cr.compensacion_id = c.id
   where cr.pedido_item_id = any (p_item_ids)
     and c.causa = 'retraso' and c.estado in ('propuesta', 'esperando_eleccion');
  if v_ids is null then return 0; end if;

  update public.pedido_items i set retraso_ofrecido_en = null
    from public.compensacion_renglones cr
   where cr.compensacion_id = any (v_ids) and cr.pedido_item_id = i.id
     and not (i.id = any (p_item_ids));
  update public.compensaciones
     set estado = 'sin_efecto', descarte_motivo = coalesce(p_motivo, descarte_motivo), actualizado_en = now()
   where id = any (v_ids);
  delete from public.compensacion_renglones where compensacion_id = any (v_ids);
  return cardinality(v_ids);
end;
$$;
revoke all on function public._ofertas_retraso_sin_efecto(uuid[], text) from public, anon, authenticated, service_role;

-- Bolsa de una CAÍDA TOTAL (§9.6 «Total»): R, Bp, Bs, Ks y lo que L2 retuvo del saldo (rs).
-- VOLÁTIL a propósito. Quien cancele un pedido completo calcula Bp con ella, con el pedido ya
-- bloqueado (cancelar_pedido_panel, _caida_total y, en 3e, cancelar_por_clienta):
--  1. Deja sin efecto las ofertas de retraso vivas. Las que esperan elección cuentan en Kp y las
--     propuestas no, pero ninguna sobrevive a un pedido cancelado: su V pasa a la total.
--  2. Descuenta lo que la pena L2 retuvo (A.3, decisión 1: no nace compensación por ello, así que
--     _bolsa lo deja dentro de Bp): Σ anticipo de los renglones 'no_liquidado' menos lo que alguna
--     compensación viva ya devolvió de ellos (el excedente del tope 'anticipo_minimo'; el saldo a
--     favor de la regla sin pena). Sale primero de Bp y, si no alcanza, de Bs. No va dentro de
--     _bolsa porque _vencer_preventa (3d) la mide antes de crear esas compensaciones.
create or replace function public._bolsa_caida(p_pedido_id uuid)
returns table (r numeric, bp numeric, bs numeric, ks numeric, rs numeric)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  b     record;
  v_ret numeric;
  v_rp  numeric;
  v_rs  numeric;
begin
  perform public._ofertas_retraso_sin_efecto(
    array(select i.id from public.pedido_items i where i.pedido_id = p_pedido_id), null);
  select * into b from public._bolsa(p_pedido_id);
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
    into v_ret
    from public.pedido_items i
   where i.pedido_id = p_pedido_id and i.cancelacion_causa = 'no_liquidado';
  v_rp := least(v_ret, b.bp);
  v_rs := least(v_ret - v_rp, b.bs);
  return query select b.r, b.bp - v_rp, b.bs - v_rs, b.ks, v_rs;
end;
$$;
revoke all on function public._bolsa_caida(uuid) from public, anon, authenticated, service_role;

-- Núcleo de toda cancelación completa (§3.6). Llama a cancelar_pedido
-- (intacta), que exige sesión de panel: los procesos sin sesión usan
-- _cancelar_pedido_interno (3e).
create or replace function public._caida_total(p_pedido_id uuid, p_origen text, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_estado  public.estado_pedido;
  v_cliente uuid;
  v_cupon   uuid;
  v_b       record;
begin
  select estado, cliente_id, cupon_id into v_estado, v_cliente, v_cupon
    from public.pedidos where id = p_pedido_id for update;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;
  if v_estado = 'cancelado' then return; end if;

  select * into v_b from public._bolsa_caida(p_pedido_id);
  -- Con saldo ya comprometido en compensaciones (Ks > 0) o retenido por L2 (rs > 0),
  -- reponer_credito_pedido no debe devolver S completo: se marca antes y aquí se
  -- repone lo que toca.
  if v_b.ks > 0 or v_b.rs > 0 then
    update public.pedidos set credito_devuelto = true where id = p_pedido_id;
  end if;
  perform public.cancelar_pedido(p_pedido_id, p_motivo);
  -- trg_pedidos_origen_cancelacion (3a, Tarea 8) solo respeta el origen que trae
  -- el UPDATE que cancela, y cancelar_pedido (intacta) no lo trae: con sesión
  -- deja 'panel'. Se fija después, sin tocar estado (el trigger no se repite).
  update public.pedidos set cancelado_origen = p_origen
   where id = p_pedido_id and cancelado_origen is distinct from p_origen;
  if v_b.ks > 0 or v_b.rs > 0 then
    -- Lo que reponer_credito_pedido ya no hizo: el uso del cupón y S − Ks − Sr − retenido.
    if v_cupon is not null then
      update public.cupones set usos_actuales = greatest(0, usos_actuales - 1) where id = v_cupon;
    end if;
    if v_b.bs > 0 and v_cliente is not null then
      insert into public.saldos_a_favor(cliente_id, monto, origen, estado, pedido_origen_id)
      values (v_cliente, v_b.bs, 'otro', 'disponible', p_pedido_id);
    end if;
  end if;
end;
$$;
revoke all on function public._caida_total(uuid, text, text) from public, anon, authenticated, service_role;

-- D12 (decisión del usuario, 2026-11-29): por dónde se devuelve un reembolso del pedido.
-- 'mercadopago' si todo lo cobrado entró por Mercado Pago (la dueña lo devuelve desde su
-- cuenta de MP, con el folio del pago); si no, 'transferencia' a la CLABE de la clienta.
-- Invoker a propósito: el panel la lee como campo calculado de PostgREST
-- (pedidos?select=…,reembolso_por) con su RLS; dentro de una función definer ve todo.
create or replace function public.reembolso_por(p public.pedidos)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select case when bool_and(pg.tipo = 'mercadopago') then 'mercadopago' else 'transferencia' end
    from public.pagos pg
   where pg.pedido_id = p.id and pg.estado = 'aprobado' and pg.monto > 0;
$$;
revoke all on function public.reembolso_por(public.pedidos) from public, anon;
grant execute on function public.reembolso_por(public.pedidos) to authenticated, service_role;

create or replace function public.cancelar_pedido_panel(
  p_pedido_id uuid,
  p_motivo text,
  p_destino text default 'ofrecer_eleccion',
  p_constancia jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ped      record;
  v_b        record;
  v_motivo   text := btrim(coalesce(p_motivo, ''));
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
  r          record;
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;
  if char_length(v_motivo) not between 5 and 500
     or p_destino is null
     or p_destino not in ('ofrecer_eleccion', 'reembolso', 'credito', 'fuera_del_sitio') then
    raise exception 'MOTIVO_INVALIDO';
  end if;

  -- Locks (§3.6): los pagos pendientes y luego el pedido.
  perform 1 from public.pagos
   where pedido_id = p_pedido_id and estado = 'pendiente'
   order by id for update;
  select id, estado, metodo_pago into v_ped
    from public.pedidos where id = p_pedido_id for update;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;
  if v_ped.estado = 'cancelado' then
    return jsonb_build_object('ok', true, 'ya_cancelado', true);
  end if;
  -- Un entregado solo se cancela al recibir la devolución (T20, 3e).
  if v_ped.estado = 'entregado' then raise exception 'PEDIDO_ESTADO_NO_VALIDABLE'; end if;
  if exists (select 1
               from public.comprobantes c
               join public.pagos pg on pg.id = c.pago_id
              where pg.pedido_id = p_pedido_id and pg.estado = 'pendiente'
                and c.estado_revision = 'en_revision') then
    raise exception 'COMPROBANTE_POR_REVISAR';
  end if;

  -- Bp de la caída total (ofertas de retraso sin efecto y sin lo que retuvo L2).
  select * into v_b from public._bolsa_caida(p_pedido_id);
  if v_b.r > 0 and not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  select public.reembolso_por(p) into v_medio from public.pedidos p where p.id = p_pedido_id;  -- D12

  -- LFPC 92 (A.5, COH-21): reembolso o saldo a favor solo con la elección de la
  -- clienta registrada; sin ella, el único destino es ofrecer_eleccion.
  if v_b.bp > 0 and p_destino <> 'ofrecer_eleccion' then
    begin
      v_fecha := (v_c->>'fecha')::date;
    exception when others then
      v_fecha := null;
    end;
    v_eleccion := coalesce(v_c->>'medio', '') in ('whatsapp', 'correo')
      and v_fecha is not null and v_fecha <= v_hoy
      and v_c->'telefono_coincide' = 'true'::jsonb
      and char_length(v_nota) between 5 and 500;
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
    for r in
      select variante_id, sum(cantidad)::int as cantidad
        from public.pedido_items
       where pedido_id = p_pedido_id and es_preventa = false and variante_id is not null
       group by variante_id
       order by variante_id
    loop
      perform 1 from public.inventario where variante_id = r.variante_id for update;
      update public.inventario
         set stock_reservado = greatest(0, stock_reservado - r.cantidad), actualizado_en = now()
       where variante_id = r.variante_id;
    end loop;
  end if;

  perform public._caida_total(p_pedido_id, 'panel', v_motivo);

  if v_b.bp > 0 then
    -- Total (§9.6): monto_de_pago = Bp; el saldo aplicado ya lo devolvió la caída.
    v_comp := public._crear_compensacion(
      p_pedido_id, 'cancelacion_con_pago',
      case when v_ped.metodo_pago = 'contra_entrega'
           then array['reembolso', 'credito', 'efectivo']
           else array['reembolso', 'credito'] end,
      v_b.bp, 0, null, null, 'esperando_eleccion', v_motivo);

    if p_destino = 'ofrecer_eleccion' then
      perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
        jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');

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
          jsonb_build_object('compensacion_id', v_comp),
          'credito_emitido:' || v_comp || ':' || floor(extract(epoch from now()))::bigint,
          now() + interval '7 days');
      else
        perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
          jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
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
        jsonb_build_object('compensacion_id', v_comp),
        'reembolso_registrado:' || v_comp || ':' || floor(extract(epoch from now()))::bigint,
        now() + interval '7 days');

    else -- fuera_del_sitio: la dueña ya le devolvió por fuera.
      update public.compensaciones
         set estado = 'transferido', opcion_elegida = 'reembolso', monto_transferir = v_b.bp,
             elegido_en = now(), elegido_por = 'tienda_whatsapp',
             transferido_en = now(), transferido_por = auth.uid(),
             referencia = v_ref, nota = v_motivo || ' · ' || v_nota
       where id = v_comp;
    end if;
  end if;

  return jsonb_build_object('ok', true, 'compensacion_id', v_comp,
                            'destino', case when v_b.bp > 0 then p_destino end);
end;
$$;
revoke all on function public.cancelar_pedido_panel(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.cancelar_pedido_panel(uuid, text, text, jsonb) to authenticated;

-- I4 (§1.7) redefinido por 3b (mapa §4.1: §A es de 3a): las piezas apartadas
-- solo cuentan en pedidos no cancelados. Un cancelado ya las soltó (trigger 9):
-- si aún las trae, es una fuga y se marca.
create or replace function public._descuadre_reservas(p_variantes uuid[] default null)
returns table (variante_id uuid, reservado int, esperado int)
language sql
stable
security definer
set search_path = ''
as $$
  with contado as (
    select pi.variante_id, sum(pi.cantidad)::int as u
      from public.pedido_items pi
      join public.pedidos p on p.id = pi.pedido_id
     where not pi.es_preventa and pi.variante_id is not null
       and ((p.estado in ('pendiente_pago','por_validar','preventa_anticipo')
             and not exists (select 1 from public.pagos g
                              where g.pedido_id = p.id and g.estado in ('aprobado','rechazado')))
         or (p.metodo_pago = 'contra_entrega' and p.estado in ('en_preparacion','enviado','en_reparto')
             and not exists (select 1 from public.pagos g where g.pedido_id = p.id and g.estado = 'aprobado')))
     group by pi.variante_id
  ), apartado as (
    select pi.variante_id, sum(pi.piezas_apartadas)::int as u
      from public.pedido_items pi
      join public.pedidos p on p.id = pi.pedido_id
     where pi.piezas_apartadas > 0 and pi.variante_id is not null and p.estado <> 'cancelado'
     group by pi.variante_id
  )
  select i.variante_id, i.stock_reservado, coalesce(c.u, 0) + coalesce(a.u, 0)
    from public.inventario i
    left join contado c on c.variante_id = i.variante_id
    left join apartado a on a.variante_id = i.variante_id
   where (p_variantes is null or i.variante_id = any (p_variantes))
     and i.stock_reservado <> coalesce(c.u, 0) + coalesce(a.u, 0)
   order by i.variante_id;
$$;
revoke all on function public._descuadre_reservas(uuid[]) from public, anon, authenticated, service_role;

-- ── B7 · Aprobar una ronda (spec §3.6; T6, T11, T16, T18; A.5; A.1.1) ───────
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
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;
  if p_modo is null or p_modo not in ('surtir', 'registrar_y_compensar')
     or p_monto_recibido is null or p_monto_recibido <> v_recibido
     or char_length(coalesce(v_ref, '')) > 120
     or p_fecha_transferencia > v_hoy then
    raise exception 'MOTIVO_INVALIDO';
  end if;

  -- Locks (§3.1): pago → pedido → comprobantes.
  select id, pedido_id, tipo, concepto, estado, monto, vence_en into v_pago
    from public.pagos where id = p_pago_id for update;
  if not found then raise exception 'PAGO_INEXISTENTE'; end if;
  if v_pago.tipo <> 'transferencia_manual' then raise exception 'METODO_NO_VALIDABLE_MANUALMENTE'; end if;
  select id, estado, cancelado_origen, cancelado_en, credito_devuelto into v_ped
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

  v_abierto := v_ped.estado <> 'cancelado';
  if p_modo = 'registrar_y_compensar' and v_abierto and not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- A.5 (COH-27): solo hay fecha, sin hora; el mismo día del vencimiento cuenta a tiempo.
  v_a_tiempo := p_fecha_transferencia is not null and v_pago.vence_en is not null
    and p_fecha_transferencia <= (v_pago.vence_en at time zone 'America/Mexico_City')::date;

  update public.pagos
     set monto_recibido = v_recibido,
         referencia_externa = coalesce(v_ref, referencia_externa),
         fecha_transferencia = coalesce(p_fecha_transferencia, fecha_transferencia)
   where id = p_pago_id;

  -- ── registrar_y_compensar ──
  if p_modo = 'registrar_y_compensar' then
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
    v_comp := public._crear_compensacion(
      v_ped.id, v_causa, array['reembolso', 'credito'],
      case when v_abierto then v_b.bp else least(v_recibido, v_b.bp) end,
      0, p_pago_id, null, 'esperando_eleccion', null);
    perform public._encolar_aviso(v_ped.id, 'compensacion_ofrecida', 'clienta',
      jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
    return jsonb_build_object('ok', true, 'modo', p_modo, 'compensacion_id', v_comp, 'causa', v_causa);
  end if;

  -- ── surtir ──
  -- Guarda de reactivación (§3.6, I5).
  if not v_abierto and (
       v_ped.cancelado_origen is distinct from 'plazo'
       or v_ped.cancelado_en < now() - make_interval(days => public._plazo('tardio_dias')::int)
       or v_pago.concepto in ('saldo', 'envio_extra')
       or v_ped.credito_devuelto
       or exists (select 1 from public.compensaciones
                   where pedido_id = v_ped.id and estado not in ('cancelada', 'sin_efecto'))
       or exists (select 1 from public.pedido_items
                   where pedido_id = v_ped.id and cancelado_en is not null)) then
    raise exception 'NO_REACTIVABLE';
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

  -- Pago de más (A.5, RL-23): se le avisa y elige; en un anticipo puede
  -- abonarlo al saldo (si cabe en lo que le falta pagar).
  v_sobra := v_recibido - v_pago.monto;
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

-- ── B8 · Adjuntar desde el panel (spec §3.6; A.3; A.5 COH-27) ────────────────
-- Stub (regla de los stubs, mapa §3.2): 3d lo redefine en §D. Devuelve null =
-- nada que revertir. Si 3d revierte la pena, reabre el pago para que el
-- comprobante entre.
create or replace function public._revertir_pena_preventa(p_pago_id uuid, p_fecha_transferencia date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return null;
end;
$$;
revoke all on function public._revertir_pena_preventa(uuid, date) from public, anon, authenticated, service_role;

create or replace function public.adjuntar_comprobante_panel(
  p_pago_id uuid,
  p_ruta text,
  p_nota text,
  p_sha256 text,
  p_fecha_transferencia date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago  record;
  v_id    uuid;
  v_dueno uuid;
  v_ronda smallint;
  v_pena  jsonb;
  v_ruta  text := nullif(btrim(coalesce(p_ruta, '')), '');
  v_nota  text := nullif(btrim(coalesce(p_nota, '')), '');
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;
  if (v_ruta is null and char_length(coalesce(v_nota, '')) < 5)
     or char_length(coalesce(v_nota, '')) > 500
     or p_sha256 !~ '^[0-9a-f]{64}$'
     or p_fecha_transferencia > (now() at time zone 'America/Mexico_City')::date then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  if v_ruta like '/%' or v_ruta like '%..%' or char_length(v_ruta) > 300 then
    raise exception 'RUTA_INVALIDA';
  end if;

  -- Locks (§3.1): pago → pedido; el trigger BEFORE de 3a los vuelve a tomar en el mismo orden.
  select id, pedido_id, tipo, estado, cerrado_en into v_pago
    from public.pagos where id = p_pago_id for update;
  if not found then raise exception 'PAGO_INEXISTENTE'; end if;
  if v_pago.tipo <> 'transferencia_manual' then raise exception 'METODO_NO_VALIDABLE_MANUALMENTE'; end if;
  perform 1 from public.pedidos where id = v_pago.pedido_id for update;

  -- Idempotencia por ruta (uq_comprobantes_archivo).
  if v_ruta is not null then
    select id, pago_id into v_id, v_dueno from public.comprobantes where archivo_url = v_ruta;
    if found then
      if v_dueno <> p_pago_id then raise exception 'RUTA_INVALIDA'; end if;
      return jsonb_build_object('ok', true, 'ya_registrado', true, 'comprobante_id', v_id);
    end if;
  end if;
  if v_pago.estado <> 'pendiente' then raise exception 'PAGO_NO_PENDIENTE'; end if;

  -- Un pago cerrado (saldo de una preventa vencida, A.3) solo acepta el
  -- comprobante si 3d revierte la pena y lo reabre.
  if v_pago.cerrado_en is not null then
    v_pena := public._revertir_pena_preventa(p_pago_id, p_fecha_transferencia);
  end if;

  update public.pagos
     set fecha_transferencia = coalesce(p_fecha_transferencia, fecha_transferencia)
   where id = p_pago_id;

  perform set_config('saskesita.via_rpc', 'on', true);
  insert into public.comprobantes(pago_id, archivo_url, origen, subido_por, sha256, nota)
  values (p_pago_id, v_ruta, 'panel', auth.uid(), p_sha256, v_nota)
  returning id, ronda into v_id, v_ronda;
  perform set_config('saskesita.via_rpc', 'off', true);

  return jsonb_build_object('ok', true, 'comprobante_id', v_id, 'ronda', v_ronda, 'pena', v_pena);
end;
$$;
revoke all on function public.adjuntar_comprobante_panel(uuid, text, text, text, date) from public, anon, authenticated;
grant execute on function public.adjuntar_comprobante_panel(uuid, text, text, text, date) to authenticated;

-- ── B9 · Extender plazos (spec §3.6 «Plazos», §6) ──────────────────────────
create or replace function public.extender_plazo_pago(p_pago_id uuid, p_horas int, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago   record;
  v_estado public.estado_pedido;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_vence  timestamptz;
  v_usadas int;
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;
  if p_horas is null or p_horas not between 1 and 168 then raise exception 'HORAS_FUERA_DE_RANGO'; end if;
  if char_length(v_motivo) not between 5 and 500 then raise exception 'MOTIVO_INVALIDO'; end if;

  -- Locks (§3.1): pago → pedido.
  select id, pedido_id, estado, vence_en, cerrado_en into v_pago
    from public.pagos where id = p_pago_id for update;
  if not found then raise exception 'PAGO_INEXISTENTE'; end if;
  select estado into v_estado from public.pedidos where id = v_pago.pedido_id for update;
  if v_estado = 'cancelado' then raise exception 'PEDIDO_CERRADO'; end if;
  -- El saldo «esperando aviso» (vence_en nulo) arranca con iniciar_plazo_liquidacion (3d).
  if v_pago.estado <> 'pendiente' or v_pago.cerrado_en is not null or v_pago.vence_en is null then
    raise exception 'PAGO_NO_PENDIENTE';
  end if;
  -- D-C: con una ronda abierta el plazo no corre; se decide al revisarla.
  if exists (select 1 from public.comprobantes c
              where c.pago_id = p_pago_id and c.estado_revision = 'en_revision') then
    raise exception 'COMPROBANTE_EN_REVISION';
  end if;
  -- D-A: 168 h en total por pago. La bitácora es append-only y la fila de cada
  -- extensión se escribe bajo el lock del pago, así que la suma es exacta.
  select coalesce(sum((a.datos_despues->>'horas')::int), 0) into v_usadas
    from public.auditoria_pedidos a
   where a.registro_id = p_pago_id and a.tabla = 'pagos' and a.accion = 'EXTENDER_PLAZO';
  if v_usadas + p_horas > 168 then
    raise exception 'TOPE_AMPLIACION'
      using detail = jsonb_build_object('horas_restantes', 168 - v_usadas)::text;
  end if;

  v_vence := greatest(v_pago.vence_en, now()) + make_interval(hours => p_horas);
  update public.pagos
     set vence_en = v_vence,
         -- Mismo criterio que el rechazo: el recordatorio se rearma solo si le
         -- queda su ventana más 12 h.
         recordatorio_en = case
           when v_vence - now() > make_interval(hours => public._plazo('recordatorio_horas_antes')::int + 12)
             then null else recordatorio_en end
   where id = p_pago_id;

  -- El cambio ya lo registra trg_audit_pagos; esta fila guarda el porqué.
  insert into public.auditoria_pedidos(tabla, registro_id, accion, datos_antes, datos_despues)
  values ('pagos', p_pago_id, 'EXTENDER_PLAZO',
          jsonb_build_object('vence_en', v_pago.vence_en),
          jsonb_build_object('vence_en', v_vence, 'horas', p_horas, 'motivo', v_motivo));

  perform public._encolar_aviso(v_pago.pedido_id, 'plazo_extendido', 'clienta',
    jsonb_build_object('pago_id', p_pago_id, 'vence_en', v_vence),
    'ext:' || p_pago_id || ':' || floor(extract(epoch from v_vence))::bigint, v_vence);

  return jsonb_build_object('ok', true, 'vence_en', v_vence);
end;
$$;
revoke all on function public.extender_plazo_pago(uuid, int, text) from public, anon, authenticated;
grant execute on function public.extender_plazo_pago(uuid, int, text) to authenticated;

-- Para cuando se pausa la subida o falla el correo (§10 caso 35).
create or replace function public.extender_plazos_masivo(p_horas int, p_motivo text)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r      record;
  v_cont int := 0;
begin
  if not public.es_personal('{administradora}') then raise exception 'ROL_INSUFICIENTE'; end if;
  if p_horas is null or p_horas not between 1 and 48 then raise exception 'HORAS_FUERA_DE_RANGO'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) not between 5 and 500 then raise exception 'MOTIVO_INVALIDO'; end if;

  for r in
    select pg.id
      from public.pagos pg
      join public.pedidos pe on pe.id = pg.pedido_id
     where pg.tipo = 'transferencia_manual' and pg.estado = 'pendiente' and pg.cerrado_en is null
       and pg.vence_en > now() and pg.vence_en <= now() + interval '24 hours'
       and pe.estado <> 'cancelado'
       and not exists (select 1 from public.comprobantes c
                        where c.pago_id = pg.id and c.estado_revision = 'en_revision')
     order by pg.id
     -- pago → pedido (§3.1); un pedido ocupado se salta en vez de esperarlo.
     for update of pg, pe skip locked
  loop
    begin
      perform public.extender_plazo_pago(r.id, p_horas, p_motivo);
      v_cont := v_cont + 1;
    exception when raise_exception then
      -- D-A y D-C: el que pasaría el tope o tiene ronda abierta se omite en silencio.
      if sqlerrm not in ('TOPE_AMPLIACION', 'COMPROBANTE_EN_REVISION') then raise; end if;
    end;
  end loop;
  return v_cont;
end;
$$;
revoke all on function public.extender_plazos_masivo(int, text) from public, anon, authenticated;
grant execute on function public.extender_plazos_masivo(int, text) to authenticated;

-- ── B10 · Contra entrega desde el panel (spec §3.6; T7, T7b, T17, T19) ──────
create or replace function public.registrar_pago_contra_entrega(p_pedido_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_res jsonb;
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;
  -- Locks (§3.1): el pago antes que el pedido que bloquea registrar_pago_efectivo,
  -- como cancelar_pedido_panel y entregar_contra_entrega.
  perform 1 from public.pagos
   where pedido_id = p_pedido_id and estado = 'pendiente'
   order by id for update;
  v_res := public.registrar_pago_efectivo(p_pedido_id);
  -- 0033 dice «ya pagado» por el estado; un legado (#1005) en logística sigue
  -- con el pago pendiente: ese se cierra con «Entregado y pagado».
  if coalesce((v_res->>'ya_pagado')::boolean, false)
     and exists (select 1 from public.pagos
                  where pedido_id = p_pedido_id and tipo = 'contra_entrega' and estado = 'pendiente') then
    raise exception 'ESTADO_NO_COBRABLE';
  end if;
  return v_res;
end;
$$;
revoke all on function public.registrar_pago_contra_entrega(uuid) from public, anon, authenticated;
grant execute on function public.registrar_pago_contra_entrega(uuid) to authenticated;

create or replace function public.entregar_contra_entrega(p_pedido_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ped       record;
  v_aprobado  boolean;
  v_pendiente boolean;
  v_actual    int;
  v_reservado int;
  r           record;
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;

  -- Locks (§3.1): el pago pendiente, el pedido y luego el inventario por variante.
  perform 1 from public.pagos
   where pedido_id = p_pedido_id and estado = 'pendiente'
   order by id for update;
  select id, estado, metodo_pago, cancelado_origen, cancelado_en, credito_devuelto into v_ped
    from public.pedidos where id = p_pedido_id for update;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;
  if v_ped.metodo_pago <> 'contra_entrega' then raise exception 'METODO_NO_ES_EFECTIVO'; end if;
  if v_ped.estado = 'entregado' then
    return jsonb_build_object('ok', true, 'ya_entregado', true);
  end if;
  v_aprobado := exists (select 1 from public.pagos
                         where pedido_id = p_pedido_id and tipo = 'contra_entrega' and estado = 'aprobado');
  v_pendiente := exists (select 1 from public.pagos
                          where pedido_id = p_pedido_id and tipo = 'contra_entrega' and estado = 'pendiente');

  -- Un solo correo (entregado_contra_entrega): se suprimen los genéricos de
  -- pagado y entregado que dispararían estos cambios de estado.
  perform set_config('saskesita.aviso_especifico', 'on', true);

  if v_ped.estado = 'pendiente_pago' then
    -- T7b: cobra y convierte la reserva en venta (0033).
    perform public.registrar_pago_efectivo(p_pedido_id);

  elsif v_ped.estado in ('pagado', 'en_preparacion', 'enviado', 'en_reparto') and v_aprobado then
    null; -- ya cobrado: solo se entrega.

  elsif v_ped.estado in ('en_preparacion', 'enviado', 'en_reparto') and v_pendiente then
    -- T19 (legado #1005): la reserva sigue puesta; se vende y se cobra.
    for r in
      select variante_id, sum(cantidad)::int as cantidad
        from public.pedido_items
       where pedido_id = p_pedido_id and es_preventa = false and variante_id is not null
       group by variante_id
       order by variante_id
    loop
      select stock_actual into v_actual from public.inventario where variante_id = r.variante_id for update;
      if not found then raise exception 'INVENTARIO_INEXISTENTE'; end if;
      if v_actual < r.cantidad then raise exception 'SIN_STOCK'; end if;
      update public.inventario
         set stock_actual = stock_actual - r.cantidad,
             stock_reservado = greatest(0, stock_reservado - r.cantidad),
             actualizado_en = now()
       where variante_id = r.variante_id;
      insert into public.movimientos_inventario(variante_id, delta, motivo, pedido_id)
      values (r.variante_id, -r.cantidad, 'venta_web', p_pedido_id);
    end loop;
    update public.pagos set estado = 'aprobado'
     where pedido_id = p_pedido_id and tipo = 'contra_entrega' and estado = 'pendiente';

  elsif v_ped.estado = 'cancelado' then
    -- T17: apartado vencido hace ≤ tardio_dias; su reserva ya se liberó.
    if v_ped.cancelado_origen is distinct from 'plazo'
       or v_ped.cancelado_en < now() - make_interval(days => public._plazo('tardio_dias')::int)
       or v_ped.credito_devuelto
       or not v_pendiente then
      raise exception 'NO_REACTIVABLE';
    end if;
    for r in
      select variante_id, sum(cantidad)::int as cantidad
        from public.pedido_items
       where pedido_id = p_pedido_id and es_preventa = false and variante_id is not null
       group by variante_id
       order by variante_id
    loop
      select stock_actual, stock_reservado into v_actual, v_reservado
        from public.inventario where variante_id = r.variante_id for update;
      if not found or v_actual - v_reservado < r.cantidad then raise exception 'SIN_STOCK_TARDIO'; end if;
      update public.inventario
         set stock_actual = stock_actual - r.cantidad, actualizado_en = now()
       where variante_id = r.variante_id;
      insert into public.movimientos_inventario(variante_id, delta, motivo, pedido_id)
      values (r.variante_id, -r.cantidad, 'venta_web', p_pedido_id);
    end loop;
    update public.pagos set estado = 'aprobado'
     where pedido_id = p_pedido_id and tipo = 'contra_entrega' and estado = 'pendiente';

  else
    raise exception 'ESTADO_NO_COBRABLE';
  end if;

  update public.pedidos
     set estado = 'entregado', entregado_en = now(),
         cancelado_origen = null, cancelado_en = null, cancelado_por = null, motivo_cancelacion = null
   where id = p_pedido_id;
  perform set_config('saskesita.aviso_especifico', 'off', true);

  perform public._encolar_aviso(p_pedido_id, 'entregado_contra_entrega', 'clienta', '{}'::jsonb,
                                'ce:' || p_pedido_id, now() + interval '48 hours');
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.entregar_contra_entrega(uuid) from public, anon, authenticated;
grant execute on function public.entregar_contra_entrega(uuid) to authenticated;

-- ── B11 · confirmar_pago_externo con la clienta que ya canceló (decisión D11) ──
-- Única excepción al «byte a byte» de spec §3.2 (decisión del usuario, 2026-11-29;
-- mapa §2.3): es la de 0034:487 tal cual, salvo las líneas marcadas «D11».
create or replace function public.confirmar_pago_externo(p_numero text, p_referencia text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pedido uuid; v_pago_id uuid; v_estado_pago estado_pago;
  v_estado_pedido estado_pedido; v_sostiene boolean; v_falta_stock boolean := false;
  v_credito_dev boolean := false; v_actual int; v_reservado int; r record;
  v_b record; v_comp uuid;  -- D11
begin
  select id into v_pedido from pedidos where numero = p_numero;
  if v_pedido is null then return jsonb_build_object('ok', false, 'error', 'PEDIDO_INEXISTENTE'); end if;

  select id, estado into v_pago_id, v_estado_pago
    from pagos
   where pedido_id = v_pedido and tipo = 'mercadopago'::metodo_pago
   order by (estado <> 'aprobado'::estado_pago) desc, creado_en desc
   limit 1
   for update;
  if v_pago_id is null then return jsonb_build_object('ok', false, 'error', 'SIN_PAGO'); end if;
  -- D11: el reintento de un pago tardío tampoco debe mandar «pago confirmado» (webhook, 3h).
  if v_estado_pago = 'aprobado' then return jsonb_build_object('ok', true, 'ya_aprobado', true,
    'tardio', exists (select 1 from pedidos where id = v_pedido and estado = 'cancelado')); end if;

  -- 0034: lock + guarda de estado (igual que validar_pago).
  select estado, credito_devuelto into v_estado_pedido, v_credito_dev
    from pedidos where id = v_pedido for update;
  if v_estado_pedido not in ('pendiente_pago','por_validar','cancelado') then
    return jsonb_build_object('ok', false, 'error', 'PEDIDO_ESTADO_NO_VALIDABLE');
  end if;
  v_sostiene := v_estado_pedido in ('pendiente_pago','por_validar');

  -- D11: si la clienta canceló, el pago no reactiva el pedido: se registra como pago
  -- tardío y va a la cola de compensación, como un tardío de transferencia.
  if v_estado_pedido = 'cancelado'
     and (select cancelado_origen from pedidos where id = v_pedido) = 'clienta' then
    update pagos set estado = 'aprobado', referencia_externa = coalesce(p_referencia, referencia_externa) where id = v_pago_id;
    update pedidos set requiere_reembolso = true where id = v_pedido;
    select * into v_b from public._bolsa(v_pedido);
    v_comp := public._crear_compensacion(
      v_pedido, 'pago_tardio', array['reembolso', 'credito'],
      least((select monto from pagos where id = v_pago_id), v_b.bp), 0, v_pago_id, null,
      'esperando_eleccion', 'Pago de Mercado Pago después de que la clienta canceló');
    perform public._encolar_aviso(v_pedido, 'compensacion_ofrecida', 'clienta',
      jsonb_build_object('compensacion_id', v_comp), 'comp_of:' || v_comp, now() + interval '7 days');
    perform public._encolar_aviso(v_pedido, 'tienda_pago_tardio', 'tienda',
      jsonb_build_object('pago_id', v_pago_id, 'mercadopago', true),
      'tienda_comp:' || v_pago_id || ':mp', now() + interval '24 hours');
    return jsonb_build_object('ok', true, 'tardio', true, 'compensacion_id', v_comp);
  end if;

  for r in select variante_id, sum(cantidad) as cantidad from pedido_items
           where pedido_id = v_pedido and es_preventa = false and variante_id is not null
           group by variante_id
  loop
    select stock_actual, stock_reservado into v_actual, v_reservado
      from inventario where variante_id = r.variante_id for update;
    if not found then continue; end if;
    if v_sostiene then
      if v_actual < r.cantidad then v_falta_stock := true; end if;
    else
      if (v_actual - v_reservado) < r.cantidad then v_falta_stock := true; end if;
    end if;
  end loop;

  update pagos set estado = 'aprobado', referencia_externa = coalesce(p_referencia, referencia_externa) where id = v_pago_id;

  -- No reactivar un cancelado sin stock o con crédito ya devuelto → reembolso.
  if v_falta_stock or ((not v_sostiene) and v_credito_dev) then
    update pedidos set requiere_reembolso = true where id = v_pedido;
    return jsonb_build_object('ok', false, 'requiere_reembolso', true);
  end if;

  for r in select variante_id, cantidad from pedido_items
           where pedido_id = v_pedido and es_preventa = false and variante_id is not null
  loop
    if v_sostiene then
      update inventario set stock_actual = stock_actual - r.cantidad,
        stock_reservado = greatest(0, stock_reservado - r.cantidad), actualizado_en = now()
        where variante_id = r.variante_id;
    else
      update inventario set stock_actual = stock_actual - r.cantidad, actualizado_en = now()
        where variante_id = r.variante_id;
    end if;
    insert into movimientos_inventario(variante_id, delta, motivo, pedido_id) values (r.variante_id, -r.cantidad, 'venta_web', v_pedido);
  end loop;

  update pedidos set estado = case
    when exists (select 1 from pedido_items where pedido_id = v_pedido and es_preventa) then 'preventa_anticipo'::estado_pedido
    else 'pagado'::estado_pedido end,
    requiere_reembolso = false
  where id = v_pedido;

  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.confirmar_pago_externo(text, text) from public, anon, authenticated;
grant execute on function public.confirmar_pago_externo(text, text) to service_role;

-- <<< 0036 §B





-- >>> 0036 §C acceso y subida (3c)
-- ── 3c · helpers internos [C] ───────────────────────────────────────────────

-- Número de pedido tal como lo escribe la clienta: «SK-01023», «sk-1023»,
-- «1023» o «#1023». Gana la coincidencia exacta (la semilla usa «#NNNN»).
create or replace function public._pedido_por_numero(p_numero text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_exacto  text := upper(btrim(coalesce(p_numero, '')));
  v_digitos text;
  v_id      uuid;
begin
  if v_exacto = '' or length(v_exacto) > 20 then
    return null;
  end if;
  if v_exacto ~ '^(SK-?|#)?[0-9]+$' then
    v_digitos := nullif(ltrim(regexp_replace(v_exacto, '[^0-9]', '', 'g'), '0'), '');
  end if;
  select pe.id into v_id
    from public.pedidos pe
   where pe.eliminado_en is null
     and pe.numero in (v_exacto,
                       'SK-' || lpad(v_digitos, greatest(5, length(v_digitos)), '0'),
                       '#' || v_digitos)
   order by (pe.numero = v_exacto) desc, pe.creado_en desc
   limit 1;
  return v_id;
end;
$$;
revoke all on function public._pedido_por_numero(text) from public, anon, authenticated, service_role;

-- «ana@dominio.mx» → «an***@dominio.mx»; con 1 o 2 letras antes de la @, deja 1.
create or replace function public._enmascarar_correo(p_email text)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select case
           when position('@' in coalesce(p_email, '')) > 1 then
             left(split_part(p_email, '@', 1),
                  case when length(split_part(p_email, '@', 1)) <= 2 then 1 else 2 end)
             || '***@' || split_part(p_email, '@', 2)
         end;
$$;
revoke all on function public._enmascarar_correo(text) from public, anon, authenticated, service_role;

-- Aviso de seguridad a la clienta (enlace_pedido, acceso_recuperado,
-- enlaces_revocados, correo_corregido): clave por segundo, caduca en 24 h.
create or replace function public._aviso_seguridad(p_pedido_id uuid, p_tipo text, p_datos jsonb default '{}'::jsonb)
returns bigint
language sql
security definer
set search_path = ''
as $$
  select public._encolar_aviso(
           p_pedido_id, p_tipo, 'clienta', p_datos,
           'seg:' || p_pedido_id || ':' || p_tipo || ':' || floor(extract(epoch from now()))::bigint,
           now() + interval '24 hours');
$$;
revoke all on function public._aviso_seguridad(uuid, text, jsonb) from public, anon, authenticated, service_role;

-- ── 3c · enlace privado [S] ─────────────────────────────────────────────────

-- Abre un enlace vigente. No lo gasta; ultimo_uso_en como mucho cada 10 min.
create or replace function public.abrir_acceso(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acc record;
begin
  perform public._solo_servidor();
  if p_token is null or left(p_token, 4) <> 'skp_' or length(p_token) > 100 then
    return null;
  end if;
  select a.id, a.expira_en, a.ultimo_uso_en, pe.numero
    into v_acc
    from public.pedido_accesos a
    join public.pedidos pe on pe.id = a.pedido_id
   where a.token_hash = public._hash(p_token)
     and a.revocado_en is null
     and a.expira_en > now()
     and pe.eliminado_en is null;
  if not found then
    return null;
  end if;
  if v_acc.ultimo_uso_en is null or v_acc.ultimo_uso_en < now() - interval '10 minutes' then
    update public.pedido_accesos set ultimo_uso_en = now() where id = v_acc.id;
  end if;
  return jsonb_build_object('numero', v_acc.numero, 'expira_en', v_acc.expira_en);
end;
$$;
revoke all on function public.abrir_acceso(text) from public, anon, authenticated;
grant execute on function public.abrir_acceso(text) to service_role;

-- El trabajador de correos (3f) arma el token con HMAC por aviso y registra
-- aquí su sha256. Idempotente por aviso: el reintento manda el mismo cuerpo.
create or replace function public.registrar_acceso_aviso(p_aviso_id bigint, p_token_hash bytea)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_aviso  record;
  v_expira timestamptz;
begin
  perform public._solo_servidor();
  select av.pedido_id, av.para, av.tipo into v_aviso from public.avisos av where av.id = p_aviso_id;
  -- correo_corregido va al correo ANTERIOR (quizá de otra persona): nunca lleva enlace.
  if not found or v_aviso.para <> 'clienta' or v_aviso.pedido_id is null
     or v_aviso.tipo = 'correo_corregido'
     or p_token_hash is null or length(p_token_hash) <> 32 then
    return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
  end if;
  insert into public.pedido_accesos (pedido_id, token_hash, aviso_id, origen, expira_en)
  values (v_aviso.pedido_id, p_token_hash, p_aviso_id, 'correo',
          now() + make_interval(days => public._plazo('enlace_dias')::int))
  on conflict (aviso_id) do nothing
  returning expira_en into v_expira;
  if v_expira is not null then
    return jsonb_build_object('ok', true, 'nuevo', true, 'expira_en', v_expira);
  end if;
  select a.expira_en into v_expira from public.pedido_accesos a where a.aviso_id = p_aviso_id;
  return jsonb_build_object('ok', true, 'nuevo', false, 'expira_en', v_expira);
end;
$$;
revoke all on function public.registrar_acceso_aviso(bigint, bytea) from public, anon, authenticated;
grant execute on function public.registrar_acceso_aviso(bigint, bytea) to service_role;

-- «Cerrar en este dispositivo»: revoca solo ese token.
create or replace function public.revocar_acceso(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._solo_servidor();
  if p_token is null or left(p_token, 4) <> 'skp_' then
    return;
  end if;
  update public.pedido_accesos
     set revocado_en = now()
   where token_hash = public._hash(p_token)
     and revocado_en is null;
end;
$$;
revoke all on function public.revocar_acceso(text) from public, anon, authenticated;
grant execute on function public.revocar_acceso(text) to service_role;

-- «¿Compartiste este enlace? Genera uno nuevo»: revoca todos y el enlace nuevo
-- sale por correo (enlaces_revocados) a pedidos.email. Tope: 3 al día.
create or replace function public.rotar_accesos(p_numero text, p_token text, p_auth_uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acc record;
  v_n   int;
begin
  perform public._solo_servidor();
  select * into v_acc from public._acceso_pedido(p_numero, p_token, p_auth_uid);
  if not found then
    return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
  end if;
  if not public.consumir_rate_limit('rotar:' || v_acc.pedido_id, 3, 86400) then
    return jsonb_build_object('ok', false, 'error', 'DEMASIADOS_INTENTOS');
  end if;
  perform 1 from public.pedidos where id = v_acc.pedido_id for update;
  update public.pedido_accesos
     set revocado_en = now()
   where pedido_id = v_acc.pedido_id
     and revocado_en is null;
  get diagnostics v_n = row_count;
  perform public._aviso_seguridad(v_acc.pedido_id, 'enlaces_revocados');
  return jsonb_build_object('ok', true, 'revocados', v_n);
end;
$$;
revoke all on function public.rotar_accesos(text, text, uuid) from public, anon, authenticated;
grant execute on function public.rotar_accesos(text, text, uuid) to service_role;

-- Token vencido o revocado (cookie corta de /pedido/recuperar): manda un
-- enlace nuevo al correo guardado. Tope: 3 al día por pedido.
create or replace function public.reenviar_enlace_vencido(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ped record;
begin
  perform public._solo_servidor();
  if p_token is null or left(p_token, 4) <> 'skp_' or length(p_token) > 100 then
    return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
  end if;
  select pe.id, pe.email
    into v_ped
    from public.pedido_accesos a
    join public.pedidos pe on pe.id = a.pedido_id
   where a.token_hash = public._hash(p_token)
     and pe.eliminado_en is null;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
  end if;
  if not public.consumir_rate_limit('reenviar:' || v_ped.id, 3, 86400) then
    return jsonb_build_object('ok', false, 'error', 'DEMASIADOS_INTENTOS');
  end if;
  perform public._aviso_seguridad(v_ped.id, 'enlace_pedido');
  return jsonb_build_object('ok', true, 'correo_enmascarado', public._enmascarar_correo(v_ped.email));
end;
$$;
revoke all on function public.reenviar_enlace_vencido(text) from public, anon, authenticated;
grant execute on function public.reenviar_enlace_vencido(text) to service_role;

-- ── 3c · códigos de un solo uso ─────────────────────────────────────────────

-- Genera un código de 6 dígitos para un propósito (recuperar_enlace,
-- confirmar_compensacion o cancelar_compra). Topes por pedido y propósito:
-- 3 por hora y 10 al día. Invalida los anteriores. Bloquea el pedido.
create or replace function public._emitir_codigo(p_pedido_id uuid, p_proposito text, p_contexto_hash bytea default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email  text;
  v_hora   int;
  v_dia    int;
  v_codigo text;
  v_id     uuid := gen_random_uuid();
begin
  select pe.email into v_email from public.pedidos pe where pe.id = p_pedido_id for update;
  if not found then
    return jsonb_build_object('enviar', false);
  end if;
  select count(*) filter (where ca.creado_en > now() - interval '1 hour'),
         count(*) filter (where ca.creado_en > now() - interval '1 day')
    into v_hora, v_dia
    from public.codigos_acceso ca
   where ca.pedido_id = p_pedido_id
     and ca.proposito = p_proposito;
  if v_hora >= 3 or v_dia >= 10 then
    return jsonb_build_object('enviar', false);
  end if;
  update public.codigos_acceso
     set invalidado_en = now()
   where pedido_id = p_pedido_id
     and proposito = p_proposito
     and usado_en is null
     and invalidado_en is null;
  -- 6 dígitos de 4 bytes aleatorios; el sesgo del módulo (2^32 mod 10^6) es despreciable.
  v_codigo := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
  insert into public.codigos_acceso (id, pedido_id, proposito, codigo_hash, contexto_hash, creado_en, expira_en)
  values (v_id, p_pedido_id, p_proposito,
          public._hash(p_pedido_id::text || ':' || v_codigo), p_contexto_hash,
          now(), now() + make_interval(mins => public._plazo('codigo_minutos')::int));
  return jsonb_build_object('enviar', true, 'para', v_email, 'codigo', v_codigo, 'codigo_id', v_id);
end;
$$;
revoke all on function public._emitir_codigo(uuid, text, bytea) from public, anon, authenticated, service_role;

-- Consume el código vigente más reciente del propósito. Acierto: lo marca usado
-- y devuelve su id. Fallo: suma un intento y al 5.º lo invalida; devuelve null.
-- Bloquea el pedido primero (igual que _emitir_codigo).
-- Ojo (3e): si quien la llama termina en raise, el intento se deshace.
create or replace function public._consumir_codigo(p_pedido_id uuid, p_proposito text, p_codigo text, p_contexto_hash bytea default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c record;
begin
  -- Mismo orden que _emitir_codigo (pedido y luego código): al revés se cruzan y da 40P01.
  perform 1 from public.pedidos pe where pe.id = p_pedido_id for update;
  select ca.id, ca.codigo_hash, ca.contexto_hash
    into v_c
    from public.codigos_acceso ca
   where ca.pedido_id = p_pedido_id
     and ca.proposito = p_proposito
     and ca.usado_en is null
     and ca.invalidado_en is null
     and ca.expira_en > now()
   order by ca.creado_en desc
   limit 1
   for update;
  if not found then
    return null;
  end if;
  if coalesce(p_codigo, '') ~ '^[0-9]{6}$'
     and v_c.codigo_hash = public._hash(p_pedido_id::text || ':' || p_codigo)
     and v_c.contexto_hash is not distinct from p_contexto_hash then
    update public.codigos_acceso set usado_en = now() where id = v_c.id;
    return v_c.id;
  end if;
  update public.codigos_acceso
     set intentos = intentos + 1,
         invalidado_en = case when intentos + 1 >= 5 then now() end
   where id = v_c.id;
  return null;
end;
$$;
revoke all on function public._consumir_codigo(uuid, text, text, bytea) from public, anon, authenticated, service_role;

-- Recuperación: el servidor responde siempre «Si los datos coinciden, te
-- enviamos un código» y solo manda el correo si enviar = true.
create or replace function public.solicitar_codigo(p_numero text, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido uuid;
begin
  perform public._solo_servidor();
  v_pedido := public._pedido_por_numero(p_numero);
  if v_pedido is null
     or not exists (select 1 from public.pedidos pe
                     where pe.id = v_pedido
                       and lower(pe.email) = lower(btrim(coalesce(p_email, '')))) then
    return jsonb_build_object('enviar', false);
  end if;
  return public._emitir_codigo(v_pedido, 'recuperar_enlace');
end;
$$;
revoke all on function public.solicitar_codigo(text, text) from public, anon, authenticated;
grant execute on function public.solicitar_codigo(text, text) to service_role;

-- Resultado del envío directo con Resend (los códigos no pasan por la bandeja).
create or replace function public.marcar_envio_codigo(p_codigo_id uuid, p_ok boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._solo_servidor();
  update public.codigos_acceso
     set envio_fallido_en = case when p_ok then null else now() end
   where id = p_codigo_id;
end;
$$;
revoke all on function public.marcar_envio_codigo(uuid, boolean) from public, anon, authenticated;
grant execute on function public.marcar_envio_codigo(uuid, boolean) to service_role;

-- Canje: una sola respuesta de error. Al acertar emite un enlace (origen
-- recuperacion), no revoca los demás y encola acceso_recuperado.
create or replace function public.canjear_codigo(p_numero text, p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido uuid;
  v_token  text;
  v_expira timestamptz;
begin
  perform public._solo_servidor();
  v_pedido := public._pedido_por_numero(p_numero);
  if v_pedido is null then
    return jsonb_build_object('ok', false, 'error', 'CODIGO_INVALIDO');
  end if;
  if public._consumir_codigo(v_pedido, 'recuperar_enlace', p_codigo) is null then
    return jsonb_build_object('ok', false, 'error', 'CODIGO_INVALIDO');
  end if;
  v_token := public._emitir_acceso(v_pedido, 'recuperacion');
  select a.expira_en into v_expira from public.pedido_accesos a where a.token_hash = public._hash(v_token);
  perform public._aviso_seguridad(v_pedido, 'acceso_recuperado');
  return jsonb_build_object('ok', true, 'token', v_token, 'expira_en', v_expira,
                            'numero', (select pe.numero from public.pedidos pe where pe.id = v_pedido));
end;
$$;
revoke all on function public.canjear_codigo(text, text) from public, anon, authenticated;
grant execute on function public.canjear_codigo(text, text) to service_role;

-- ── 3c · panel [P] ──────────────────────────────────────────────────────────

-- Reenvía el enlace al correo del pedido; con p_revocar, revoca los anteriores.
create or replace function public.reenviar_enlace_pedido(p_pedido_id uuid, p_revocar boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n     int := 0;
  v_aviso bigint;
begin
  if not public.es_personal('{administradora,auxiliar}'::public.rol_admin[]) then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  perform 1 from public.pedidos pe where pe.id = p_pedido_id and pe.eliminado_en is null for update;
  if not found then
    raise exception 'PEDIDO_INEXISTENTE';
  end if;
  if coalesce(p_revocar, false) then
    update public.pedido_accesos
       set revocado_en = now()
     where pedido_id = p_pedido_id
       and revocado_en is null;
    get diagnostics v_n = row_count;
  end if;
  v_aviso := public._aviso_seguridad(p_pedido_id, 'enlace_pedido');
  return jsonb_build_object('ok', true, 'revocados', v_n, 'aviso_id', v_aviso);
end;
$$;
revoke all on function public.reenviar_enlace_pedido(uuid, boolean) from public, anon, authenticated;
grant execute on function public.reenviar_enlace_pedido(uuid, boolean) to authenticated;

-- Corrige el correo: revoca los enlaces, deja el correo anterior y el motivo en
-- la bitácora (correo_corregido lleva solo su auditoria_id, sin datos
-- personales) y encola un enlace nuevo al correo corregido.
create or replace function public.corregir_correo_pedido(p_pedido_id uuid, p_email text, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email    text := lower(btrim(coalesce(p_email, '')));
  v_motivo   text := btrim(coalesce(p_motivo, ''));
  v_anterior text;
  v_audit    bigint;
begin
  if not public.es_personal('{administradora}'::public.rol_admin[]) then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    return jsonb_build_object('ok', false, 'error', 'CORREO_INVALIDO');
  end if;
  if char_length(v_motivo) not between 5 and 500 then
    return jsonb_build_object('ok', false, 'error', 'MOTIVO_INVALIDO');
  end if;
  select pe.email into v_anterior
    from public.pedidos pe
   where pe.id = p_pedido_id and pe.eliminado_en is null
   for update;
  if not found then
    raise exception 'PEDIDO_INEXISTENTE';
  end if;
  if lower(v_anterior) = v_email then
    return jsonb_build_object('ok', true, 'sin_cambio', true);
  end if;
  update public.pedidos set email = v_email where id = p_pedido_id;
  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
  values ('pedidos', p_pedido_id, 'CORREGIR_CORREO',
          jsonb_build_object('email', v_anterior),
          jsonb_build_object('email', v_email, 'motivo', v_motivo))
  returning id into v_audit;
  update public.pedido_accesos
     set revocado_en = now()
   where pedido_id = p_pedido_id
     and revocado_en is null;
  -- Un código pendiente pudo llegar al correo equivocado: canjear_codigo no compara
  -- el correo, así que también se invalida (pedido -> códigos, como _consumir_codigo).
  update public.codigos_acceso
     set invalidado_en = now()
   where pedido_id = p_pedido_id
     and usado_en is null
     and invalidado_en is null;
  -- Verificación cruzada: el render congelado (3f) lleva el destinatario; los
  -- avisos pendientes se vuelven a armar con el correo nuevo en su próximo intento.
  update public.avisos
     set render = null
   where pedido_id = p_pedido_id and para = 'clienta'
     and enviado_en is null and descartado_en is null;
  perform public._aviso_seguridad(p_pedido_id, 'correo_corregido', jsonb_build_object('auditoria_id', v_audit));
  perform public._aviso_seguridad(p_pedido_id, 'enlace_pedido');
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.corregir_correo_pedido(uuid, text, text) from public, anon, authenticated;
grant execute on function public.corregir_correo_pedido(uuid, text, text) to authenticated;

-- ── 3c · subida de comprobantes ─────────────────────────────────────────────

-- Pago pendiente y no cerrado que hoy cuenta para la clienta. Saldo y
-- envio_extra no conviven pendientes (3d cierra el envio_extra al llegar la
-- preventa); si conviven, gana el que ya tiene ronda abierta.
create or replace function public._pago_vigente(p_pedido_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select pg.id
    from public.pagos pg
   where pg.pedido_id = p_pedido_id
     and pg.estado = 'pendiente'
     and pg.cerrado_en is null
   order by exists (select 1 from public.comprobantes c
                     where c.pago_id = pg.id and c.estado_revision = 'en_revision') desc,
            case pg.concepto when 'saldo' then 1 when 'envio_extra' then 2 else 0 end,
            pg.creado_en desc
   limit 1;
$$;
revoke all on function public._pago_vigente(uuid) from public, anon, authenticated, service_role;

-- ¿Se puede subir un comprobante al pago vigente? (spec §3.5, A.2)
create or replace function public._pago_subible(p_pedido_id uuid)
returns table (pago_id uuid, motivo text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_ped   record;
  v_pago  record;
  v_total int;
  v_rech  int;
begin
  select pe.estado, pe.cancelado_origen, pe.cancelado_en
    into v_ped
    from public.pedidos pe where pe.id = p_pedido_id;
  select pg.id, pg.tipo, pg.monto, pg.concepto
    into v_pago
    from public.pagos pg where pg.id = public._pago_vigente(p_pedido_id);
  if v_pago.id is null then
    return query select null::uuid, 'PAGO_NO_PENDIENTE'::text;
    return;
  end if;
  if v_pago.tipo <> 'transferencia_manual' or v_pago.monto <= 0 then
    return query select null::uuid, 'PAGO_NO_ACEPTA_COMPROBANTE'::text;
    return;
  end if;
  if v_ped.estado = 'cancelado' then
    -- Tardío: cancelado por plazo, proveedor o la clienta, dentro de tardio_dias,
    -- sin pagos aprobados y con el pago inicial pendiente.
    if v_ped.cancelado_origen is null
       or v_ped.cancelado_origen not in ('plazo', 'proveedor', 'clienta')
       -- Sin fecha de cancelación (legado) no hay ventana de tardío.
       or v_ped.cancelado_en is null
       or v_ped.cancelado_en < now() - make_interval(days => public._plazo('tardio_dias')::int)
       or v_pago.concepto not in ('completo', 'anticipo')
       or exists (select 1 from public.pagos a where a.pedido_id = p_pedido_id and a.estado = 'aprobado') then
      return query select null::uuid, 'PEDIDO_CERRADO'::text;
      return;
    end if;
  elsif not ((v_ped.estado in ('pendiente_pago', 'por_validar') and v_pago.concepto in ('completo', 'anticipo'))
          or (v_ped.estado in ('preventa_anticipo', 'por_validar') and v_pago.concepto in ('saldo', 'envio_extra'))) then
    return query select null::uuid, 'PAGO_NO_PENDIENTE'::text;
    return;
  end if;
  select count(*),
         count(distinct c.ronda) filter (where c.estado_revision = 'rechazado'
                                           and coalesce(c.tipo_rechazo, 'otro') <> 'monto_incompleto')
    into v_total, v_rech
    from public.comprobantes c
   where c.pago_id = v_pago.id;
  if v_total >= public._plazo('max_comprobantes') or v_rech >= public._plazo('max_rechazos') then
    return query select v_pago.id, 'LIMITE_COMPROBANTES'::text;
    return;
  end if;
  return query select v_pago.id, null::text;
end;
$$;
revoke all on function public._pago_subible(uuid) from public, anon, authenticated, service_role;

-- Lo subió quien pregunta: el mismo enlace (acceso_id) o la misma sesión.
create or replace function public._comprobante_propio(p_comprobante_id uuid, p_acceso_id uuid, p_por_sesion boolean, p_auth_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.comprobantes c
     where c.id = p_comprobante_id
       and ((p_acceso_id is not null and c.acceso_id = p_acceso_id)
            or (coalesce(p_por_sesion, false) and p_auth_uid is not null and c.subido_por = p_auth_uid)));
$$;
revoke all on function public._comprobante_propio(uuid, uuid, boolean, uuid) from public, anon, authenticated, service_role;

-- Sin efectos: confirmarSubidaAction (3g) valida con esto que la ruta es de
-- este pedido y este pago ANTES de descargar el archivo.
create or replace function public.contexto_subida(p_numero text, p_token text, p_auth_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_acc record;
  v_sub record;
begin
  perform public._solo_servidor();
  select * into v_acc from public._acceso_pedido(p_numero, p_token, p_auth_uid);
  if not found then
    return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
  end if;
  select * into v_sub from public._pago_subible(v_acc.pedido_id);
  if v_sub.pago_id is null then
    return jsonb_build_object('ok', false, 'error', v_sub.motivo);
  end if;
  return jsonb_build_object('ok', true, 'pedido_id', v_acc.pedido_id, 'pago_id', v_sub.pago_id,
                            'prefijo', 'pedidos/' || v_acc.pedido_id || '/' || v_sub.pago_id || '/');
end;
$$;
revoke all on function public.contexto_subida(text, text, uuid) from public, anon, authenticated;
grant execute on function public.contexto_subida(text, text, uuid) to service_role;

-- Antes de firmar la URL de subida. Devuelve errores en jsonb (no raise) para
-- que los contadores de consumir_rate_limit queden guardados.
create or replace function public.autorizar_subida_comprobante(
  p_numero text, p_token text, p_auth_uid uuid, p_mime text, p_tamano int,
  p_modo text, p_reemplaza_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acc   record;
  v_sub   record;
  v_ext   text;
  v_bytes bigint;
begin
  perform public._solo_servidor();
  if p_modo is null or p_modo not in ('agregar', 'reemplazar') then
    raise exception 'MODO_INVALIDO';
  end if;
  select * into v_acc from public._acceso_pedido(p_numero, p_token, p_auth_uid);
  if not found then
    return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
  end if;
  v_ext := case p_mime when 'image/png' then 'png' when 'image/jpeg' then 'jpg'
                       when 'image/webp' then 'webp' when 'application/pdf' then 'pdf' end;
  if v_ext is null or p_tamano is null or p_tamano not between 1 and 5242880 then
    return jsonb_build_object('ok', false, 'error', 'ARCHIVO_INVALIDO');
  end if;
  select * into v_sub from public._pago_subible(v_acc.pedido_id);
  if v_sub.pago_id is null or v_sub.motivo is not null then
    return jsonb_build_object('ok', false, 'error', v_sub.motivo);
  end if;
  if p_modo = 'agregar' then
    if (select count(*) from public.comprobantes c
         where c.pago_id = v_sub.pago_id and c.estado_revision = 'en_revision')
       >= public._plazo('max_en_revision') then
      return jsonb_build_object('ok', false, 'error', 'LIMITE_COMPROBANTES');
    end if;
  elsif not exists (select 1 from public.comprobantes c
                     where c.id = p_reemplaza_id and c.pago_id = v_sub.pago_id
                       and c.estado_revision = 'en_revision')
        or not public._comprobante_propio(p_reemplaza_id, v_acc.acceso_id, v_acc.por_sesion, p_auth_uid) then
    return jsonb_build_object('ok', false, 'error', 'REEMPLAZO_AJENO');
  end if;
  if not public.consumir_rate_limit('subida:' || v_sub.pago_id, public._plazo('subidas_dia_pago')::int, 86400) then
    return jsonb_build_object('ok', false, 'error', 'DEMASIADOS_INTENTOS');
  end if;
  if not public.consumir_rate_limit('subidas:global', public._plazo('cuota_subidas_dia')::int, 86400) then
    return jsonb_build_object('ok', false, 'error', 'CUOTA_DIARIA');
  end if;
  select coalesce(sum(c.tamano_bytes), 0) into v_bytes
    from public.comprobantes c
   where c.subido_en >= (date_trunc('day', now() at time zone 'America/Mexico_City') at time zone 'America/Mexico_City');
  if v_bytes + p_tamano > public._plazo('cuota_mb_dia') * 1048576 then
    return jsonb_build_object('ok', false, 'error', 'CUOTA_DIARIA');
  end if;
  return jsonb_build_object('ok', true, 'pedido_id', v_acc.pedido_id, 'pago_id', v_sub.pago_id,
                            'prefijo', 'pedidos/' || v_acc.pedido_id || '/' || v_sub.pago_id || '/',
                            'extension', v_ext);
end;
$$;
revoke all on function public.autorizar_subida_comprobante(text, text, uuid, text, int, text, uuid) from public, anon, authenticated;
grant execute on function public.autorizar_subida_comprobante(text, text, uuid, text, int, text, uuid) to service_role;

-- Registra el archivo ya subido con URL firmada. Locks pago → pedido (los
-- mismos que el trigger de 3a y que aprobar_revision), repite las guardas e
-- inserta con la bandera de vía. Idempotente por ruta.
create or replace function public.registrar_comprobante(
  p_numero text, p_token text, p_auth_uid uuid, p_ruta text, p_sha256 text,
  p_modo text, p_reemplaza_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acc      record;
  v_prev     record;
  v_sub      record;
  v_obj      record;
  v_pago_id  uuid;
  v_mime_ext text;
  v_id       uuid;
  v_ronda    smallint;
  v_estado   public.estado_pedido;
  v_via_prev text;
begin
  perform public._solo_servidor();
  if p_modo is null or p_modo not in ('agregar', 'reemplazar') then
    raise exception 'MODO_INVALIDO';
  end if;
  select * into v_acc from public._acceso_pedido(p_numero, p_token, p_auth_uid);
  if not found then
    return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
  end if;
  if p_ruta is null then
    return jsonb_build_object('ok', false, 'error', 'RUTA_INVALIDA');
  end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'error', 'ARCHIVO_INVALIDO');
  end if;

  -- Idempotencia: la misma ruta ya registrada en este pedido.
  select c.id, c.ronda, pg.pedido_id
    into v_prev
    from public.comprobantes c
    join public.pagos pg on pg.id = c.pago_id
   where c.archivo_url = p_ruta;
  if found then
    if v_prev.pedido_id <> v_acc.pedido_id then
      return jsonb_build_object('ok', false, 'error', 'RUTA_INVALIDA');
    end if;
    select pe.estado into v_estado from public.pedidos pe where pe.id = v_acc.pedido_id;
    return jsonb_build_object('ok', true, 'comprobante_id', v_prev.id, 'ronda', v_prev.ronda,
                              'estado_pedido', v_estado, 'ya_registrado', true);
  end if;

  v_pago_id := public._pago_vigente(v_acc.pedido_id);
  if v_pago_id is null then
    return jsonb_build_object('ok', false, 'error', 'PAGO_NO_PENDIENTE');
  end if;
  perform 1 from public.pagos pg where pg.id = v_pago_id for update;
  perform 1 from public.pedidos pe where pe.id = v_acc.pedido_id for update;

  -- Bajo lock: doble clic concurrente con la misma ruta.
  select c.id, c.ronda into v_prev from public.comprobantes c where c.archivo_url = p_ruta;
  if found then
    select pe.estado into v_estado from public.pedidos pe where pe.id = v_acc.pedido_id;
    return jsonb_build_object('ok', true, 'comprobante_id', v_prev.id, 'ronda', v_prev.ronda,
                              'estado_pedido', v_estado, 'ya_registrado', true);
  end if;

  -- Bajo lock: el cron o el panel pudieron cambiar el pedido.
  select * into v_sub from public._pago_subible(v_acc.pedido_id);
  if v_sub.motivo is not null then
    return jsonb_build_object('ok', false, 'error', v_sub.motivo);
  end if;
  if v_sub.pago_id is distinct from v_pago_id then
    return jsonb_build_object('ok', false, 'error', 'PAGO_NO_PENDIENTE');
  end if;

  if p_ruta !~ ('^pedidos/' || v_acc.pedido_id || '/' || v_pago_id || '/[0-9a-f-]{36}[.](png|jpg|webp|pdf)$') then
    return jsonb_build_object('ok', false, 'error', 'RUTA_INVALIDA');
  end if;
  v_mime_ext := case substring(p_ruta from '[.]([a-z]+)$')
                  when 'png' then 'image/png' when 'jpg' then 'image/jpeg'
                  when 'webp' then 'image/webp' when 'pdf' then 'application/pdf' end;
  select o.metadata->>'mimetype' as mime, (o.metadata->>'size')::bigint as tamano
    into v_obj
    from storage.objects o
   where o.bucket_id = 'comprobantes' and o.name = p_ruta;
  if not found or v_obj.mime is distinct from v_mime_ext
     or v_obj.tamano is null or v_obj.tamano not between 1 and 5242880 then
    return jsonb_build_object('ok', false, 'error', 'ARCHIVO_INVALIDO');
  end if;

  if p_modo = 'agregar' then
    if (select count(*) from public.comprobantes c
         where c.pago_id = v_pago_id and c.estado_revision = 'en_revision')
       >= public._plazo('max_en_revision') then
      return jsonb_build_object('ok', false, 'error', 'LIMITE_COMPROBANTES');
    end if;
  else
    if not public._comprobante_propio(p_reemplaza_id, v_acc.acceso_id, v_acc.por_sesion, p_auth_uid) then
      return jsonb_build_object('ok', false, 'error', 'REEMPLAZO_AJENO');
    end if;
    update public.comprobantes
       set estado_revision = 'sustituido'
     where id = p_reemplaza_id
       and pago_id = v_pago_id
       and estado_revision = 'en_revision';
    if not found then
      return jsonb_build_object('ok', false, 'error', 'REEMPLAZO_AJENO');
    end if;
  end if;

  -- Regla de 3a: quien prende la bandera la regresa a su valor anterior.
  v_via_prev := coalesce(current_setting('saskesita.via_rpc', true), '');
  perform set_config('saskesita.via_rpc', 'on', true);
  insert into public.comprobantes (pago_id, archivo_url, origen, acceso_id, subido_por, mime, tamano_bytes, sha256)
  values (v_pago_id, p_ruta,
          case when v_acc.por_sesion then 'cuenta' else 'enlace' end,
          v_acc.acceso_id,
          case when v_acc.por_sesion then p_auth_uid end,
          v_obj.mime, v_obj.tamano::int, p_sha256)
  returning id, ronda into v_id, v_ronda;
  perform set_config('saskesita.via_rpc', v_via_prev, true);

  select pe.estado into v_estado from public.pedidos pe where pe.id = v_acc.pedido_id;
  return jsonb_build_object('ok', true, 'comprobante_id', v_id, 'ronda', v_ronda,
                            'estado_pedido', v_estado, 'ya_registrado', false);
end;
$$;
revoke all on function public.registrar_comprobante(text, text, uuid, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.registrar_comprobante(text, text, uuid, text, text, text, uuid) to service_role;

-- ── 3c · «Mi pedido» ────────────────────────────────────────────────────────

-- Stubs: 3d (§D) y 3e (§E) los redefinen con create or replace. Deben seguir
-- siendo stable y sin escrituras, porque mi_pedido es stable.
create or replace function public._mi_pedido_mixto(p_pedido_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select null::jsonb;
$$;
revoke all on function public._mi_pedido_mixto(uuid) from public, anon, authenticated, service_role;

create or replace function public._mi_pedido_compensaciones(p_pedido_id uuid, p_por_sesion boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select '[]'::jsonb;
$$;
revoke all on function public._mi_pedido_compensaciones(uuid, boolean) from public, anon, authenticated, service_role;

create or replace function public._mi_pedido_cancelacion(p_pedido_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select '{"puede_cancelar": false, "solo_preventa": false, "cancelar_hasta": null, "devolucion": null}'::jsonb;
$$;
revoke all on function public._mi_pedido_cancelacion(uuid) from public, anon, authenticated, service_role;

-- Lectura de la clienta (mapa §3.8). Sin acceso: null. Nunca lleva el id del
-- pago; el id de un comprobante solo si es propio; la calle solo con sesión.
create or replace function public.mi_pedido(p_numero text, p_token text, p_auth_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_acc              record;
  v_p                public.pedidos%rowtype;
  v_pago             public.pagos%rowtype;
  v_sub              record;
  v_tipo             text;
  v_paso             text;
  v_puede_subir      boolean := false;
  v_puede_reemplazar boolean := false;
  v_motivo           text;
  v_en_revision      int := 0;
  v_rech             int := 0;
  v_pago_json        jsonb;
  v_banco            jsonb;
begin
  perform public._solo_servidor();
  select * into v_acc from public._acceso_pedido(p_numero, p_token, p_auth_uid);
  if not found then
    return null;
  end if;
  select * into v_p from public.pedidos pe where pe.id = v_acc.pedido_id;

  select case
           when v_p.metodo_pago = 'contra_entrega' then 'contra_entrega'
           when count(*) filter (where i.es_preventa) = 0 then 'contado'
           when count(*) filter (where not i.es_preventa) = 0 then 'preventa'
           else 'mixto'
         end
    into v_tipo
    from public.pedido_items i
   where i.pedido_id = v_p.id;

  select * into v_pago from public.pagos pg where pg.id = public._pago_vigente(v_p.id);
  if v_pago.id is not null then
    select * into v_sub from public._pago_subible(v_p.id);
    select count(*) filter (where c.estado_revision = 'en_revision'),
           count(distinct c.ronda) filter (where c.estado_revision = 'rechazado'
                                             and coalesce(c.tipo_rechazo, 'otro') <> 'monto_incompleto')
      into v_en_revision, v_rech
      from public.comprobantes c
     where c.pago_id = v_pago.id;
    v_puede_subir := v_sub.pago_id is not distinct from v_pago.id and v_sub.motivo is null
                     and v_en_revision < public._plazo('max_en_revision');
    v_puede_reemplazar := v_sub.pago_id is not distinct from v_pago.id and v_sub.motivo is null
                          and exists (select 1 from public.comprobantes c
                                       where c.pago_id = v_pago.id and c.estado_revision = 'en_revision'
                                         and public._comprobante_propio(c.id, v_acc.acceso_id, v_acc.por_sesion, p_auth_uid));
    v_motivo := case when v_puede_subir then null else coalesce(v_sub.motivo, 'LIMITE_COMPROBANTES') end;
    v_pago_json := jsonb_build_object(
      'concepto', v_pago.concepto,
      'tipo', v_pago.tipo,
      'monto', v_pago.monto,
      'vence_en', v_pago.vence_en,
      'puede_subir', v_puede_subir,
      'motivo_no_subir', v_motivo,
      'puede_reemplazar', v_puede_reemplazar,
      'intentos_restantes', greatest(public._plazo('max_rechazos')::int - v_rech, 0),
      'ronda', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', case when r.propio then r.id end,
                 'subido_en', r.subido_en,
                 'estado', r.estado_revision,
                 'propio', r.propio) order by r.subido_en, r.id)
          from (select c.id, c.subido_en, c.estado_revision,
                       public._comprobante_propio(c.id, v_acc.acceso_id, v_acc.por_sesion, p_auth_uid) as propio
                  from public.comprobantes c
                 where c.pago_id = v_pago.id and c.estado_revision = 'en_revision') r), '[]'::jsonb),
      'rondas_previas', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'ronda', r.ronda,
                 'estado', r.estado,
                 'motivo_rechazo', r.motivo_rechazo,
                 'revisado_en', r.revisado_en) order by r.ronda)
          from (select c.ronda,
                       (array_agg(c.estado_revision order by c.revisado_en desc nulls last))[1] as estado,
                       max(c.motivo_rechazo) as motivo_rechazo,
                       max(c.revisado_en) as revisado_en
                  from public.comprobantes c
                 where c.pago_id = v_pago.id
                   and c.estado_revision in ('rechazado', 'archivado', 'aceptado')
                 group by c.ronda) r), '[]'::jsonb));
  end if;

  if v_puede_subir then
    v_banco := public._config('datos_bancarios');
    v_banco := jsonb_build_object('banco', v_banco->>'banco', 'clabe', v_banco->>'clabe',
                                  'titular', v_banco->>'titular');
  end if;

  -- Paso de la clienta (spec §1.6).
  v_paso := case v_p.estado
    when 'cancelado' then 'cancelado'
    when 'entregado' then 'entregado'
    when 'enviado' then 'enviado'
    when 'en_reparto' then 'enviado'
    when 'en_preparacion' then 'preparando'
    when 'pagado' then 'pago_verificado'
    when 'por_validar' then 'comprobante_recibido'
    when 'preventa_anticipo' then
      case when v_p.preventa_lista_en is null then 'apartado'
           when v_pago.id is null or v_pago.concepto <> 'saldo' then 'apartado'
           when v_pago.vence_en is null then 'llego'
           when v_pago.vence_en > now() then 'liquidar'
           else 'liquidar_vencido' end
    when 'pendiente_pago' then
      case when v_p.metodo_pago = 'contra_entrega' then 'pagas_al_recibir'
           when v_pago.id is not null and v_pago.concepto in ('completo', 'anticipo') then 'esperando_pago'
           else 'pago_no_aceptado' end
  end;

  return jsonb_build_object(
    'numero', v_p.numero,
    'estado', v_p.estado,
    'paso', v_paso,
    'tipo', v_tipo,
    'metodo_pago', v_p.metodo_pago,
    'creado_en', v_p.creado_en,
    'linea', coalesce((
      select jsonb_agg(jsonb_build_object('paso', e.paso, 'fecha', e.fecha) order by e.fecha, e.orden)
        from (select 'creado'::text as paso, v_p.creado_en as fecha, 0::bigint as orden
              union all
              select a.datos_despues->>'estado', a.creado_en, a.id
                from public.auditoria_pedidos a
               where a.tabla = 'pedidos' and a.registro_id = v_p.id and a.accion = 'UPDATE'
                 and a.datos_antes->>'estado' is distinct from a.datos_despues->>'estado'
              union all
              select 'llego', v_p.preventa_lista_en, 0
               where v_p.preventa_lista_en is not null) e), '[]'::jsonb),
    'renglones', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', i.id,
               'producto_nombre', i.producto_nombre,
               'variante_desc', i.variante_desc,
               'cantidad', i.cantidad,
               'precio_unitario', i.precio_unitario,
               'es_preventa', i.es_preventa,
               'anticipo_monto', i.anticipo_monto,
               'saldo_monto', i.saldo_monto,
               'llegada_prometida', i.llegada_prometida,
               'llegada_registrada_en', i.llegada_registrada_en,
               'cancelado_en', i.cancelado_en,
               'cancelacion_causa', i.cancelacion_causa,
               'detalles_empaque', i.detalles_empaque) order by i.producto_nombre, i.id)
        from public.pedido_items i
       where i.pedido_id = v_p.id), '[]'::jsonb),
    'totales', jsonb_build_object(
      'subtotal', v_p.subtotal,
      'descuento', v_p.descuento,
      'envio', v_p.envio_costo,
      'total', v_p.total,
      'saldo_aplicado', v_p.saldo_aplicado,
      'pagado', (select coalesce(sum(coalesce(pg.monto_recibido, pg.monto)), 0)
                   from public.pagos pg
                  where pg.pedido_id = v_p.id and pg.estado = 'aprobado'),
      'por_pagar_ahora', case when v_pago.id is not null and (v_p.estado <> 'cancelado' or v_puede_subir)
                              then v_pago.monto else 0 end),
    'pago', v_pago_json,
    'datos_bancarios', v_banco,
    'envio', jsonb_build_object(
      'destinatario', v_p.direccion_envio->>'nombre_destinatario',
      'calle', case when v_acc.por_sesion then v_p.direccion_envio->>'calle' end,
      'colonia', v_p.direccion_envio->>'colonia',
      'ciudad', v_p.direccion_envio->>'ciudad',
      'cp', v_p.direccion_envio->>'cp',
      'punto_entrega', v_p.direccion_envio->>'punto_entrega',
      'paqueteria', v_p.paqueteria,
      'guia', v_p.guia_tracking,
      'guia_existencia', v_p.guia_existencia),
    'cancelacion', case when v_p.estado = 'cancelado' then jsonb_build_object(
      'motivo', v_p.motivo_cancelacion,
      'cancelado_en', v_p.cancelado_en,
      'origen', v_p.cancelado_origen,
      'tardio_hasta', case when v_p.cancelado_origen in ('plazo', 'proveedor', 'clienta')
                           then v_p.cancelado_en + make_interval(days => public._plazo('tardio_dias')::int) end)
      end,
    'compensaciones', public._mi_pedido_compensaciones(v_p.id, v_acc.por_sesion),
    'cancelar', public._mi_pedido_cancelacion(v_p.id),
    'mixto_atrasado', public._mi_pedido_mixto(v_p.id),
    'terminos', jsonb_build_object('version', v_p.version_terminos, 'aceptados_en', v_p.acepto_terminos_en),
    -- A.3: la regla efectiva (la misma de _regla_no_liquidada_efectiva, 3f): «o pierdes tu anticipo» solo en retener.
    'regla_no_liquidada', case
      when coalesce((select tv.incluye_pena_l2 from public.terminos_versiones tv
                     where tv.version = v_p.version_terminos), false)
        then case when v_p.regla_no_liquidada = 'retener' and v_p.acepto_pena_preventa_en is not null
                  then 'retener' else 'saldo_a_favor' end
      else coalesce(public._config('preventa_no_liquidada_legado') #>> '{}', 'saldo_a_favor')
    end,
    'contacto', jsonb_build_object(
      'correo_enmascarado', public._enmascarar_correo(v_p.email),
      'telefono_ultimos4', nullif(right(regexp_replace(coalesce(v_p.telefono, ''), '[^0-9]', '', 'g'), 4), ''),
      'horario', public._config('horario_atencion')->>'texto'),
    'por_sesion', coalesce(v_acc.por_sesion, false));
end;
$$;
revoke all on function public.mi_pedido(text, text, uuid) from public, anon, authenticated;
grant execute on function public.mi_pedido(text, text, uuid) to service_role;

-- ── 3c · mantenimiento [S] ──────────────────────────────────────────────────

-- Archivos de pedidos/ sin comprobante registrado con esa ruta exacta. Con más
-- del tope no devuelve nada (la ruta diaria no borra) y alerta.
create or replace function public.subidas_huerfanas(p_dias int default 7, p_tope int default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rutas text[];
begin
  perform public._solo_servidor();
  select coalesce(array_agg(o.name order by o.name), '{}')
    into v_rutas
    from storage.objects o
   where o.bucket_id = 'comprobantes'
     and o.name like 'pedidos/%'
     and o.created_at < now() - make_interval(days => greatest(coalesce(p_dias, 7), 0))
     and not exists (select 1 from public.comprobantes c where c.archivo_url = o.name);
  if cardinality(v_rutas) > coalesce(p_tope, 20) then
    return jsonb_build_object(
      'rutas', '[]'::jsonb,
      'alerta', format('Hay %s archivos huérfanos en pedidos/ (tope %s): revísalos antes de borrar.',
                       cardinality(v_rutas), coalesce(p_tope, 20)));
  end if;
  return jsonb_build_object('rutas', to_jsonb(v_rutas), 'alerta', null);
end;
$$;
revoke all on function public.subidas_huerfanas(int, int) from public, anon, authenticated;
grant execute on function public.subidas_huerfanas(int, int) to service_role;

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
  r   record;
  v_n int := 0;
begin
  perform public._solo_servidor();
  -- Apagada, el aviso nacería descartado y su clave bloquearía el anuncio real.
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    raise exception 'PEDIDO_CONFIABLE_INACTIVO';
  end if;
  for r in
    select pe.id, 'seg:' || pe.id || ':enlace_pedido:' || floor(extract(epoch from p_desde))::bigint as clave
      from public.pedidos pe
     where pe.creado_en >= p_desde
       and pe.eliminado_en is null
       and pe.estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo', 'pagado',
                         'en_preparacion', 'enviado', 'en_reparto')
     order by pe.creado_en
  loop
    -- _encolar_aviso devuelve el id existente si la clave ya estaba: se cuenta antes.
    continue when exists (select 1 from public.avisos av where av.clave_idem = r.clave);
    perform public._encolar_aviso(r.id, 'enlace_pedido', 'clienta', '{}'::jsonb, r.clave,
                                  now() + interval '24 hours');
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.anunciar_enlaces_pedidos_abiertos(timestamptz) from public, anon, authenticated;
grant execute on function public.anunciar_enlaces_pedidos_abiertos(timestamptz) to service_role;
-- <<< 0036 §C





-- >>> 0036 §D preventas (3d)
-- ── 3d · D1 · Liquidación del saldo (spec §3.3.5, §3.3.6) ────────────────────

-- Núcleo SIN ROL de la aprobación del saldo: la rama «aprobar» de 0034:401-484
-- con los cambios de §3.3.5. Lo usan validar_pago_saldo (que exige es_admin),
-- _paso_lista (saldo de $0) y _cancelar_renglones_preventa.
create or replace function public._aprobar_saldo_preventa(p_pago_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido        uuid;
  v_concepto      text;
  v_estado_pago   public.estado_pago;
  v_estado_pedido public.estado_pedido;
  v_falta_stock   boolean := false;
  v_credito_dev   boolean := false;
  v_actual        int;
  v_reservado     int;
  r               record;
begin
  select pedido_id, concepto, estado into v_pedido, v_concepto, v_estado_pago
    from public.pagos where id = p_pago_id for update;
  if v_pedido is null then raise exception 'PAGO_INEXISTENTE'; end if;
  if v_concepto <> 'saldo' then raise exception 'PAGO_NO_ES_SALDO'; end if;
  if v_estado_pago = 'aprobado' then
    return jsonb_build_object('ok', true, 'ya_aprobado', true);
  end if;
  if v_estado_pago = 'rechazado' then raise exception 'PAGO_RECHAZADO_NO_APROBABLE'; end if;

  select estado, credito_devuelto into v_estado_pedido, v_credito_dev
    from public.pedidos where id = v_pedido for update;
  if v_estado_pedido not in ('por_validar', 'preventa_anticipo', 'cancelado') then
    raise exception 'PEDIDO_ESTADO_NO_VALIDABLE';
  end if;

  -- 0036: solo renglones activos y el inventario en orden. Lo apartado sale de
  -- stock_actual y stock_reservado; lo no apartado, del DISPONIBLE (0034:446 usaba stock_actual).
  for r in
    select i.variante_id, sum(i.cantidad)::int as cantidad, sum(i.piezas_apartadas)::int as apartadas
      from public.pedido_items i
     where i.pedido_id = v_pedido and i.es_preventa and i.cancelado_en is null
       and i.variante_id is not null
     group by i.variante_id
     order by i.variante_id
  loop
    select stock_actual, stock_reservado into v_actual, v_reservado
      from public.inventario where variante_id = r.variante_id for update;
    if not found then raise exception 'INVENTARIO_INEXISTENTE'; end if;
    if v_actual < r.cantidad or v_reservado < r.apartadas
       or (v_actual - v_reservado) < (r.cantidad - r.apartadas) then
      v_falta_stock := true;
    end if;
  end loop;

  update public.pagos set estado = 'aprobado' where id = p_pago_id;

  -- Cancelado y no reactivable (sin pieza o con crédito ya devuelto): reembolso (literal de 0034).
  if v_estado_pedido = 'cancelado' and (v_falta_stock or v_credito_dev) then
    update public.pedidos set requiere_reembolso = true where id = v_pedido;
    return jsonb_build_object('ok', false, 'requiere_reembolso', true);
  end if;
  if v_falta_stock then raise exception 'SIN_STOCK'; end if;

  for r in
    select i.variante_id, sum(i.cantidad)::int as cantidad, sum(i.piezas_apartadas)::int as apartadas
      from public.pedido_items i
     where i.pedido_id = v_pedido and i.es_preventa and i.cancelado_en is null
       and i.variante_id is not null
     group by i.variante_id
     order by i.variante_id
  loop
    update public.inventario
       set stock_actual = stock_actual - r.cantidad,
           stock_reservado = stock_reservado - r.apartadas,
           actualizado_en = now()
     where variante_id = r.variante_id;
    insert into public.movimientos_inventario (variante_id, delta, motivo, pedido_id)
    values (r.variante_id, -r.cantidad, 'venta_web', v_pedido);
  end loop;

  update public.pedido_items set saldo_monto = 0, piezas_apartadas = 0
   where pedido_id = v_pedido and es_preventa and cancelado_en is null;
  update public.pedidos set estado = 'pagado', requiere_reembolso = false where id = v_pedido;

  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public._aprobar_saldo_preventa(uuid) from public, anon, authenticated, service_role;

-- validar_pago_saldo: misma firma (0034:401). La aprobación vive en el núcleo;
-- el rechazo queda literal (desde 0036 trg_pagos_guarda lo frena en transferencias).
create or replace function public.validar_pago_saldo(p_pago_id uuid, aprobar boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido        uuid;
  v_concepto      text;
  v_estado_pago   public.estado_pago;
  v_estado_pedido public.estado_pedido;
begin
  if not public.es_admin() then raise exception 'NO_AUTORIZADO'; end if;

  if aprobar then
    return public._aprobar_saldo_preventa(p_pago_id);  -- 0036
  end if;

  select pedido_id, concepto, estado into v_pedido, v_concepto, v_estado_pago
    from public.pagos where id = p_pago_id for update;
  if v_pedido is null then raise exception 'PAGO_INEXISTENTE'; end if;
  if v_concepto <> 'saldo' then raise exception 'PAGO_NO_ES_SALDO'; end if;
  if v_estado_pago = 'aprobado' then raise exception 'PAGO_APROBADO_NO_RECHAZABLE'; end if;
  select estado into v_estado_pedido from public.pedidos where id = v_pedido for update;
  update public.pagos set estado = 'rechazado' where id = p_pago_id;
  if v_estado_pedido <> 'cancelado' then
    update public.pedidos set estado = 'preventa_anticipo' where id = v_pedido;
  end if;

  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.validar_pago_saldo(uuid, boolean) from public, anon, authenticated;
grant execute on function public.validar_pago_saldo(uuid, boolean) to authenticated;

-- crear_pago_saldo_preventa: misma firma (0034:805). Devuelve el pago que dejó
-- _paso_lista y ya no pasa a por_validar (0034:847): eso lo hace el primer
-- comprobante. Si lo tiene que crear, le pone 7 días. Lo revoca 3k al activar.
create or replace function public.crear_pago_saldo_preventa(p_pedido_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := auth.uid();
  v_cliente_id uuid;
  v_estado     public.estado_pedido;
  v_lista_en   timestamptz;
  v_saldo      numeric;
  v_pago_id    uuid;
  v_monto      numeric;
  v_vence      timestamptz;
begin
  if v_uid is null then raise exception 'NO_AUTENTICADO'; end if;

  select pe.estado, pe.preventa_lista_en, pe.cliente_id
    into v_estado, v_lista_en, v_cliente_id
    from public.pedidos pe
    join public.clientes c on c.id = pe.cliente_id
   where pe.id = p_pedido_id and c.auth_user_id = v_uid
   for update of pe;
  if not found then raise exception 'PEDIDO_NO_PROPIO'; end if;
  if v_estado <> 'preventa_anticipo' then raise exception 'PEDIDO_NO_LIQUIDABLE'; end if;
  if v_lista_en is null then raise exception 'PREVENTA_NO_LISTA'; end if;

  select id, monto, vence_en into v_pago_id, v_monto, v_vence
    from public.pagos
   where pedido_id = p_pedido_id and concepto = 'saldo' and estado = 'pendiente' and cerrado_en is null
   order by creado_en desc
   limit 1;
  if v_pago_id is not null then
    return jsonb_build_object('ok', true, 'pago_id', v_pago_id, 'monto', v_monto, 'vence_en', v_vence);
  end if;

  select coalesce(sum(saldo_monto), 0) into v_saldo
    from public.pedido_items
   where pedido_id = p_pedido_id and es_preventa and cancelado_en is null;
  if v_saldo <= 0 then raise exception 'SIN_SALDO_PENDIENTE'; end if;

  v_vence := public._fin_de_dia(now() + make_interval(days => public._plazo('liquidar_dias')::int));
  insert into public.pagos (pedido_id, tipo, monto, estado, concepto, vence_en)
  values (p_pedido_id, 'transferencia_manual', v_saldo, 'pendiente', 'saldo', v_vence)
  returning id into v_pago_id;

  return jsonb_build_object('ok', true, 'pago_id', v_pago_id, 'monto', v_saldo, 'vence_en', v_vence);
end;
$$;
revoke all on function public.crear_pago_saldo_preventa(uuid) from public, anon, authenticated;
grant execute on function public.crear_pago_saldo_preventa(uuid) to authenticated;

-- ── 3d · D2 · Llegada por renglón (spec §3.6 «Preventas», §9.2; A.1.1) ───────

-- Devuelve al inventario lo apartado de esos renglones (por variante_id asc).
create or replace function public._soltar_apartados(p_item_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in
    select i.variante_id, sum(i.piezas_apartadas)::int as n
      from public.pedido_items i
     where i.id = any (p_item_ids) and i.piezas_apartadas > 0 and i.variante_id is not null
     group by i.variante_id
     order by i.variante_id
  loop
    update public.inventario
       set stock_reservado = greatest(0, stock_reservado - r.n), actualizado_en = now()
     where variante_id = r.variante_id;
  end loop;
  update public.pedido_items set piezas_apartadas = 0
   where id = any (p_item_ids) and piezas_apartadas > 0;
end;
$$;
revoke all on function public._soltar_apartados(uuid[]) from public, anon, authenticated, service_role;

-- Ofertas de retraso vivas que cubren esos renglones → sin_efecto (§1.5). Los
-- otros renglones que cubría la oferta regresan al detector.
create or replace function public._ofertas_retraso_sin_efecto(p_item_ids uuid[], p_motivo text default null)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  select array_agg(distinct c.id) into v_ids
    from public.compensaciones c
    join public.compensacion_renglones cr on cr.compensacion_id = c.id
   where cr.pedido_item_id = any (p_item_ids)
     and c.causa = 'retraso' and c.estado in ('propuesta', 'esperando_eleccion');
  if v_ids is null then return 0; end if;

  update public.pedido_items i set retraso_ofrecido_en = null
    from public.compensacion_renglones cr
   where cr.compensacion_id = any (v_ids) and cr.pedido_item_id = i.id
     and not (i.id = any (p_item_ids));
  update public.compensaciones
     set estado = 'sin_efecto', descarte_motivo = coalesce(p_motivo, descarte_motivo), actualizado_en = now()
   where id = any (v_ids);
  delete from public.compensacion_renglones where compensacion_id = any (v_ids);
  return cardinality(v_ids);
end;
$$;
revoke all on function public._ofertas_retraso_sin_efecto(uuid[], text) from public, anon, authenticated, service_role;

-- A.1.1: si lo de existencia de un mixto no ha salido y la preventa llega (o se
-- cancela), el envío aparte ya no se presta. El cargo pendiente sin ronda se
-- cierra; el pagado se compensa (envio_no_prestado, sin bono). Con una ronda
-- abierta no se cierra: al aprobarse, trg_pagos_envio_extra_aprobado (D9) compensa.
create or replace function public._cerrar_envio_extra(p_pedido_id uuid)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  g     record;
  b     record;
  v_id  uuid;
  v_dp  numeric;
  v_ids uuid[] := '{}';
begin
  update public.pagos pg
     set cerrado_en = now(), cerrado_motivo = 'sistema'
   where pg.pedido_id = p_pedido_id and pg.concepto = 'envio_extra'
     and pg.estado = 'pendiente' and pg.cerrado_en is null
     and not exists (select 1 from public.comprobantes c
                      where c.pago_id = pg.id and c.estado_revision = 'en_revision');

  for g in
    select pg.id, pg.monto
      from public.pagos pg
      join public.pedidos pe on pe.id = pg.pedido_id
     where pg.pedido_id = p_pedido_id and pg.concepto = 'envio_extra'
       and pg.estado = 'aprobado' and pg.monto > 0 and pe.existencia_enviada_en is null
       and not exists (select 1 from public.compensaciones k
                        where k.pago_id = pg.id and k.causa = 'envio_no_prestado'
                          and k.estado not in ('cancelada', 'sin_efecto'))
     order by pg.id
  loop
    select * into b from public._bolsa(p_pedido_id);
    v_dp := least(g.monto, b.bp);
    if v_dp > 0 then
      v_id := public._crear_compensacion(p_pedido_id, 'envio_no_prestado', array['reembolso', 'credito'],
                v_dp, 0, g.id, null, 'esperando_eleccion',
                'El envío aparte de lo de existencia ya no se prestó');
      perform public._encolar_aviso(p_pedido_id, 'compensacion_ofrecida', 'clienta',
                jsonb_build_object('compensacion_id', v_id), 'comp_of:' || v_id,
                now() + interval '7 days');
      v_ids := v_ids || v_id;
    end if;
  end loop;

  update public.pedidos set existencia_lista_envio_en = null
   where id = p_pedido_id and existencia_enviada_en is null and existencia_lista_envio_en is not null;
  return v_ids;
end;
$$;
revoke all on function public._cerrar_envio_extra(uuid) from public, anon, authenticated, service_role;

-- La preventa llegó completa (§3.6). Se puede llamar sin rol (fase 5: repartir_fila).
create or replace function public._paso_lista(p_pedido_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_saldo numeric;
  v_pago  uuid;
  v_prev  text;
begin
  -- Orden de locks (§3.1): pagos → pedido. Aquí se tocan el saldo y el envío extra;
  -- si el llamador ya los tomó, esto no espera.
  perform 1 from public.pagos where pedido_id = p_pedido_id and estado = 'pendiente' order by id for update;
  perform 1 from public.pedidos where id = p_pedido_id for update;
  update public.pedidos set preventa_lista_en = coalesce(preventa_lista_en, now()) where id = p_pedido_id;
  perform public._cerrar_envio_extra(p_pedido_id);

  select coalesce(sum(saldo_monto), 0) into v_saldo
    from public.pedido_items
   where pedido_id = p_pedido_id and es_preventa and cancelado_en is null;
  select id into v_pago
    from public.pagos
   where pedido_id = p_pedido_id and concepto = 'saldo' and estado = 'pendiente' and cerrado_en is null
   order by creado_en desc
   limit 1;

  if v_saldo > 0 then
    if v_pago is null then
      -- vence_en nulo: el plazo arranca con el correo «¡Llegó!» (marcar_aviso, 3f) o con «Ya le avisé».
      insert into public.pagos (pedido_id, tipo, monto, estado, concepto, vence_en)
      values (p_pedido_id, 'transferencia_manual', v_saldo, 'pendiente', 'saldo', null)
      returning id into v_pago;
    else
      update public.pagos set monto = v_saldo where id = v_pago and monto <> v_saldo;
    end if;
    perform public._encolar_aviso(p_pedido_id, 'preventa_llego', 'clienta',
              jsonb_build_object('pago_id', v_pago), 'llego:' || v_pago,
              now() + make_interval(days => public._plazo('liquidar_dias')::int));
  else
    if v_pago is null then
      insert into public.pagos (pedido_id, tipo, monto, estado, concepto)
      values (p_pedido_id, 'transferencia_manual', 0, 'pendiente', 'saldo')
      returning id into v_pago;
    else
      update public.pagos set monto = 0 where id = v_pago;
    end if;
    v_prev := current_setting('saskesita.aviso_especifico', true);
    perform set_config('saskesita.aviso_especifico', 'on', true);
    perform public._aprobar_saldo_preventa(v_pago);
    perform set_config('saskesita.aviso_especifico', coalesce(v_prev, ''), true);
    perform public._encolar_aviso(p_pedido_id, 'preventa_llego_pagada', 'clienta', '{}'::jsonb,
              'llego:' || p_pedido_id, now() + interval '48 hours');
  end if;
end;
$$;
revoke all on function public._paso_lista(uuid) from public, anon, authenticated, service_role;

-- Núcleo SIN ROL de la llegada (mapa §2.4): aparta contra el disponible, por
-- renglón, sin arrancar el plazo; atómico por llamada. Si ya llegó todo lo
-- activo, _paso_lista. Fase 5: repartir_fila lo reutiliza.
create or replace function public._registrar_llegada(p_pedido_id uuid, p_item_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_estado public.estado_pedido;
  v_lista  timestamptz;
  v_ids    uuid[];
  v_faltan jsonb;
  v_restan int;
  v_paso   boolean := false;
  v_vence  timestamptz;
  r        record;
begin
  -- Orden de locks (§3.1): pagos → pedido → compensación → inventario. _paso_lista
  -- toca el saldo y el envío extra: tomarlos después del pedido chocaría con una
  -- subida de comprobante (trigger 1 de 3a: pago → pedido).
  perform 1 from public.pagos where pedido_id = p_pedido_id and estado = 'pendiente' order by id for update;
  select estado, preventa_lista_en into v_estado, v_lista
    from public.pedidos where id = p_pedido_id for update;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;
  if v_estado <> 'preventa_anticipo'
     or not exists (select 1 from public.pagos g
                     where g.pedido_id = p_pedido_id and g.concepto in ('anticipo', 'completo')
                       and g.estado = 'aprobado') then
    raise exception 'ANTICIPO_NO_VERIFICADO';
  end if;

  if p_item_ids is not null then
    if exists (select 1 from unnest(p_item_ids) as x(id)
                where not exists (select 1 from public.pedido_items i
                                   where i.id = x.id and i.pedido_id = p_pedido_id and i.es_preventa)) then
      raise exception 'RENGLON_INVALIDO';
    end if;
    if exists (select 1 from public.pedido_items i
                where i.id = any (p_item_ids)
                  and (i.llegada_registrada_en is not null or i.cancelado_en is not null)) then
      raise exception 'RENGLON_YA_LLEGO';
    end if;
  end if;

  select array_agg(i.id order by i.id) into v_ids
    from public.pedido_items i
   where i.pedido_id = p_pedido_id and i.es_preventa and i.cancelado_en is null
     and i.llegada_registrada_en is null and i.variante_id is not null
     and (p_item_ids is null or i.id = any (p_item_ids));

  if v_ids is not null then
    -- Inventario bloqueado en orden; primero se revisa todo y después se escribe.
    perform 1 from public.inventario inv
     where inv.variante_id in (select i.variante_id from public.pedido_items i where i.id = any (v_ids))
     order by inv.variante_id
       for update;
    select coalesce(jsonb_agg(jsonb_build_object('variante_id', f.variante_id, 'producto', f.producto,
                                                 'faltan', f.faltan) order by f.variante_id), '[]'::jsonb)
      into v_faltan
      from (select i.variante_id, min(i.producto_nombre) as producto,
                   sum(i.cantidad - i.piezas_apartadas)::int
                     - (min(inv.stock_actual) - min(inv.stock_reservado)) as faltan
              from public.pedido_items i
              join public.inventario inv on inv.variante_id = i.variante_id
             where i.id = any (v_ids)
             group by i.variante_id
            having sum(i.cantidad - i.piezas_apartadas) > min(inv.stock_actual) - min(inv.stock_reservado)) f;
    if jsonb_array_length(v_faltan) > 0 then
      raise exception 'SIN_STOCK_PREVENTA' using detail = v_faltan::text;
    end if;

    for r in
      select i.variante_id, sum(i.cantidad - i.piezas_apartadas)::int as n
        from public.pedido_items i
       where i.id = any (v_ids)
       group by i.variante_id
       order by i.variante_id
    loop
      update public.inventario
         set stock_reservado = stock_reservado + r.n, actualizado_en = now()
       where variante_id = r.variante_id;
    end loop;
    update public.pedido_items
       set piezas_apartadas = cantidad, llegada_registrada_en = now()
     where id = any (v_ids);
    perform public._ofertas_retraso_sin_efecto(v_ids, 'ya_llego');
  end if;

  select count(*) into v_restan
    from public.pedido_items
   where pedido_id = p_pedido_id and es_preventa and cancelado_en is null and llegada_registrada_en is null;
  if v_restan = 0 and v_lista is null then
    perform public._paso_lista(p_pedido_id);
    v_paso := true;
  end if;

  select g.vence_en into v_vence
    from public.pagos g
   where g.pedido_id = p_pedido_id and g.concepto = 'saldo' and g.estado = 'pendiente' and g.cerrado_en is null
   order by g.creado_en desc
   limit 1;
  return jsonb_build_object('ok', true, 'apartados', coalesce(cardinality(v_ids), 0),
                            'faltan', v_restan, 'lista', v_paso, 'liquidar_antes_de', v_vence);
end;
$$;
revoke all on function public._registrar_llegada(uuid, uuid[]) from public, anon, authenticated, service_role;

-- [P administradora, auxiliar] El panel registra la llegada (por renglón o de todo, p_item_ids null).
create or replace function public.registrar_llegada(p_pedido_id uuid, p_item_ids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  return public._registrar_llegada(p_pedido_id, p_item_ids);
end;
$$;
revoke all on function public.registrar_llegada(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.registrar_llegada(uuid, uuid[]) to authenticated;

-- ── 3d · D3 · Marcar lista y «Ya le avisé» (spec §3.3.4, §3.6 «Plazos») ──────

-- marcar_preventa_lista: misma firma (0014:90) = registrar_llegada(pedido, null).
-- Con la preventa ya marcada (legado), solo llena llegada_registrada_en.
create or replace function public.marcar_preventa_lista(p_pedido_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lista timestamptz;
  v_vence timestamptz;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- Orden de locks (§3.1): pagos → pedido, como _registrar_llegada.
  perform 1 from public.pagos where pedido_id = p_pedido_id and estado = 'pendiente' order by id for update;
  select preventa_lista_en into v_lista from public.pedidos where id = p_pedido_id for update;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;

  if v_lista is not null then
    update public.pedido_items set llegada_registrada_en = v_lista
     where pedido_id = p_pedido_id and es_preventa and cancelado_en is null
       and llegada_registrada_en is null;
    select g.vence_en into v_vence
      from public.pagos g
     where g.pedido_id = p_pedido_id and g.concepto = 'saldo' and g.estado = 'pendiente' and g.cerrado_en is null
     order by g.creado_en desc
     limit 1;
    return jsonb_build_object('ok', true, 'ya_marcada', true, 'faltan', 0, 'liquidar_antes_de', v_vence);
  end if;

  return public._registrar_llegada(p_pedido_id, null) || jsonb_build_object('ya_marcada', false);
end;
$$;
revoke all on function public.marcar_preventa_lista(uuid) from public, anon, authenticated;
grant execute on function public.marcar_preventa_lista(uuid) to authenticated;

-- [P administradora, auxiliar] «Ya le avisé por WhatsApp»: arranca el plazo de
-- 7 días y TAMBIÉN encola «¡Llegó!» (el plazo legal cuenta desde el correo; sin
-- él no hay pena, A.3 COH-02). Si ya había un «¡Llegó!», va con clave nueva.
create or replace function public.iniciar_plazo_liquidacion(p_pago_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pg    public.pagos;
  v_vence timestamptz;
  v_clave text;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  select * into v_pg from public.pagos where id = p_pago_id for update;
  if not found or v_pg.concepto <> 'saldo' or v_pg.estado <> 'pendiente' or v_pg.cerrado_en is not null then
    raise exception 'PAGO_NO_PENDIENTE';
  end if;
  perform 1 from public.pedidos where id = v_pg.pedido_id for update;
  if v_pg.vence_en is not null then
    return jsonb_build_object('ok', true, 'ya_iniciado', true, 'vence_en', v_pg.vence_en);
  end if;

  v_vence := public._fin_de_dia(now() + make_interval(days => public._plazo('liquidar_dias')::int));
  update public.pagos set vence_en = v_vence where id = p_pago_id;

  v_clave := 'llego:' || p_pago_id;
  if exists (select 1 from public.avisos a where a.clave_idem = v_clave) then
    v_clave := v_clave || ':wa' || extract(epoch from now())::bigint;
  end if;
  perform public._encolar_aviso(v_pg.pedido_id, 'preventa_llego', 'clienta',
            jsonb_build_object('pago_id', p_pago_id), v_clave, now() + interval '7 days');

  return jsonb_build_object('ok', true, 'vence_en', v_vence);
end;
$$;
revoke all on function public.iniciar_plazo_liquidacion(uuid) from public, anon, authenticated;
grant execute on function public.iniciar_plazo_liquidacion(uuid) to authenticated;

-- ── 3d · D4 · ¿Aplica la pena de L2? (spec A.3; decisiones 1 y 6) ────────────

-- Solo lee. Avisos entregados = enviado, sin descartar ni rebote (COH-02,
-- RL-05): «¡Llegó!» cualquiera; el recordatorio del plazo vigente (su clave
-- lleva el epoch de vence_en, como la de programar_recordatorios); la gracia
-- enviada después de vence_en. Los recorridos se cuentan en procesos_incidencias.
create or replace function public._pena_preventa(p_pedido_id uuid, p_pago_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p      public.pedidos;
  v_vence  timestamptz;
  v_l2     boolean;
  v_quiere boolean;
  v_tope   text;
  v_faltan text[] := '{}';
  v_rec    int := 0;
begin
  select * into v_p from public.pedidos where id = p_pedido_id;
  v_tope := coalesce(v_p.pena_tope, 'todo_lo_adelantado');
  v_l2 := exists (select 1 from public.terminos_versiones t
                   where t.version = v_p.version_terminos and t.incluye_pena_l2);
  if v_l2 then
    -- Sin regla guardada vale el 'saldo_a_favor' por omisión (A.3): nunca NULL, que retendría.
    v_quiere := coalesce(v_p.regla_no_liquidada, 'saldo_a_favor') = 'retener' and v_p.acepto_pena_preventa_en is not null;
  else
    -- Legado o términos sin L2 (decisión 6): manda su clave propia, 'saldo_a_favor' por omisión.
    v_quiere := coalesce(public._config('preventa_no_liquidada_legado') #>> '{}', 'saldo_a_favor') = 'retener';
  end if;

  if not v_quiere or p_pago_id is null then
    return jsonb_build_object('retener', false, 'recorrer', false, 'faltan', '[]'::jsonb,
                              'tope', v_tope, 'recorridos', 0, 'l2', v_l2);
  end if;

  select vence_en into v_vence from public.pagos where id = p_pago_id;

  if not exists (select 1 from public.avisos a
                  where a.pedido_id = p_pedido_id and a.tipo = 'preventa_llego'
                    and a.datos ->> 'pago_id' = p_pago_id::text
                    and a.enviado_en is not null and a.descartado_en is null and a.rebotado_en is null) then
    v_faltan := v_faltan || 'preventa_llego'::text;
  end if;
  if not exists (select 1 from public.avisos a
                  where a.pedido_id = p_pedido_id and a.tipo = 'recordatorio_liquidar'
                    and a.clave_idem = 'rec:' || p_pago_id || ':' || extract(epoch from v_vence)::bigint
                    and a.enviado_en is not null and a.descartado_en is null and a.rebotado_en is null) then
    v_faltan := v_faltan || 'recordatorio_liquidar'::text;
  end if;
  if not exists (select 1 from public.avisos a
                  where a.pedido_id = p_pedido_id and a.tipo = 'gracia_liquidar'
                    and a.datos ->> 'pago_id' = p_pago_id::text and a.enviado_en >= v_vence
                    and a.descartado_en is null and a.rebotado_en is null) then
    v_faltan := v_faltan || 'gracia_liquidar'::text;
  end if;

  select count(*) into v_rec
    from public.procesos_incidencias i
   where i.pedido_id = p_pedido_id and i.proceso = 'vencer_anticipos_preventa'
     and i.error like 'AVISO_NO_ENTREGADO:%:' || p_pago_id::text;

  return jsonb_build_object(
    'retener', cardinality(v_faltan) = 0,
    'recorrer', cardinality(v_faltan) > 0 and v_rec < 2,
    'faltan', to_jsonb(v_faltan),
    'tope', v_tope,
    'recorridos', v_rec,
    'l2', v_l2);
end;
$$;
revoke all on function public._pena_preventa(uuid, uuid) from public, anon, authenticated, service_role;

-- ── 3d · D5 · Vencimiento L2 (spec A.3, §3.3.3, §9.4; A.1.1 opción A) ────────

-- Vence UN pedido. Devuelve 'vencido', 'recorrido' u 'omitido'. Sin rol: lo
-- llama la cola y lo prueban las suites solo para su pedido.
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

-- vencer_anticipos_preventa: misma firma (0034:734). Pedidos en preventa_anticipo
-- cuyo saldo pendiente venció (vence_en + gracia) sin ronda abierta, más el legado
-- marcado antes de 0036 sin pago de saldo. Cada pedido en su propio bloque.
create or replace function public.vencer_anticipos_preventa()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gracia   int := public._plazo('gracia_liquidar_dias')::int;
  v_liquidar int := public._plazo('liquidar_dias')::int;
  v_n        int := 0;
  r          record;
begin
  for r in
    select pe.id as pedido_id, g.id as pago_id, pe.creado_en
      from public.pedidos pe
      join public.pagos g on g.pedido_id = pe.id
     where pe.estado = 'preventa_anticipo'
       and g.concepto = 'saldo' and g.estado = 'pendiente' and g.cerrado_en is null
       and g.vence_en is not null
       and g.vence_en + make_interval(days => v_gracia) < now()
       and not exists (select 1 from public.comprobantes c
                        where c.pago_id = g.id and c.estado_revision = 'en_revision')
    union all
    select pe.id, null::uuid, pe.creado_en
      from public.pedidos pe
     where pe.estado = 'preventa_anticipo' and pe.preventa_lista_en is not null
       and pe.preventa_lista_en < now() - make_interval(days => v_liquidar + v_gracia)
       and not exists (select 1 from public.pagos g
                        where g.pedido_id = pe.id and g.concepto = 'saldo'
                          and g.estado = 'pendiente' and g.cerrado_en is null)
     order by 3
  loop
    begin
      if public._vencer_preventa(r.pedido_id, r.pago_id) = 'vencido' then
        v_n := v_n + 1;
      end if;
    exception when others then
      insert into public.procesos_incidencias (proceso, pedido_id, error, creado_en)
      values ('vencer_anticipos_preventa', r.pedido_id, sqlerrm, now());
    end;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.vencer_anticipos_preventa() from public, anon, authenticated;

-- ── 3d · D6 · Reversa de la pena (A.3 COH-27, RL-06; A.4; A.5) ───────────────

-- Redefine el stub de §B. adjuntar_comprobante_panel (3b) lo llama con pago →
-- pedido bloqueados, ANTES de insertar el comprobante y solo si el pago está
-- cerrado. El trigger 1 de 3a no acepta comprobantes en un pago cerrado: aquí
-- se REABRE cuando aplica. No aprueba nada (todavía no hay ronda); la aprobación
-- es la normal: aprobar_revision → validar_pago_saldo.
-- null = no aplica y el pago sigue cerrado.
create or replace function public._revertir_pena_preventa(p_pago_id uuid, p_fecha_transferencia date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pg      public.pagos;
  v_p       public.pedidos;
  v_items   uuid[];
  v_vend    uuid[];
  v_limite  date;
  v_pena    boolean;
  v_apartar boolean;
  v_prev    text;
  r         record;
begin
  select * into v_pg from public.pagos where id = p_pago_id for update;
  if not found or v_pg.concepto <> 'saldo' or v_pg.estado <> 'pendiente'
     or coalesce(v_pg.cerrado_motivo, '') not in ('preventa_vencida', 'mixto_vencido') then
    return null;
  end if;
  select * into v_p from public.pedidos where id = v_pg.pedido_id for update;

  -- ¿Se aplicó la pena? La regla APLICADA queda en el aviso del vencimiento (D5).
  v_pena := exists (select 1 from public.avisos a
                     where a.clave_idem = 'vencida:' || v_p.id and a.datos ->> 'regla' = 'retener');
  v_limite := ((v_pg.vence_en + make_interval(days => public._plazo('gracia_liquidar_dias')::int))
               at time zone 'America/Mexico_City')::date;

  if not v_pena or p_fecha_transferencia is null or p_fecha_transferencia > v_limite
     -- Logística ya usó el envío original, o la clienta ya eligió lo que nació al vencer.
     -- n.º 20: enviado, en reparto o entregado con la guía de lo de existencia: el envío
     -- original no se usó (A.3 sin excepción).
     or not (v_p.estado = 'pagado' or (v_p.estado = 'cancelado' and v_p.cancelado_origen = 'preventa_vencida')
             or (v_p.estado in ('enviado', 'en_reparto', 'entregado') and v_p.existencia_enviada_en is not null
                 and v_p.guia_tracking is not distinct from v_p.guia_existencia))
     or exists (select 1 from public.compensaciones k
                 where k.pedido_id = v_p.id
                   and (k.causa = 'no_liquidado' or (k.causa = 'envio_no_prestado' and k.pago_id is null))
                   and k.estado not in ('esperando_eleccion', 'cancelada', 'sin_efecto')) then
    -- Sin reversa. Con el pedido cancelado, el comprobante entra como tardío y la
    -- dueña devuelve lo transferido con «Registrar y compensar» (pago_tardio, A.5).
    if v_p.estado = 'cancelado' then
      update public.pagos set cerrado_en = null, cerrado_motivo = null where id = p_pago_id;
      return jsonb_build_object('ok', true, 'revertida', false, 'resultado', 'tardio');
    end if;
    return null;
  end if;

  select array_agg(i.id order by i.id) into v_items
    from public.pedido_items i
   where i.pedido_id = v_p.id and i.es_preventa and i.cancelacion_causa = 'no_liquidado';
  if v_items is null then return null; end if;
  -- Las preventas pagadas completas que _vencer_preventa ya vendió (D5): siguen activas
  -- y sin apartado. Se leen ANTES de reactivar los renglones de la pena.
  select array_agg(i.id order by i.id) into v_vend
    from public.pedido_items i
   where i.pedido_id = v_p.id and i.es_preventa and i.cancelado_en is null and i.variante_id is not null;

  -- Lo que nació al vencer ya no aplica: la clienta sí pagó a tiempo.
  with anuladas as (
    update public.compensaciones k
       set estado = 'cancelada', actualizado_en = now(),
           nota = concat_ws(' · ', k.nota, 'Se revirtió la pena: la transferencia fue a tiempo')
     where k.pedido_id = v_p.id and k.estado = 'esperando_eleccion'
       and (k.causa = 'no_liquidado' or (k.causa = 'envio_no_prestado' and k.pago_id is null))
    returning k.id)
  delete from public.compensacion_renglones cr using anuladas a where cr.compensacion_id = a.id;

  -- Inventario en orden. Se aparta solo si el disponible alcanza para todo; si no,
  -- al aprobar falta la pieza y la dueña usa «Registrar y compensar» (§10 caso 28).
  perform 1 from public.inventario inv
   where inv.variante_id in (select i.variante_id from public.pedido_items i
                              where i.id = any (v_items || coalesce(v_vend, '{}')))
   order by inv.variante_id
     for update;
  -- Lo vendido al vencer vuelve al inventario como apartado: la aprobación (D1) recorre
  -- todos los renglones activos y lo vende una sola vez. El ajuste con la nota de las
  -- cancelaciones netea la venta de ese libro, así que cancelar después no repone dos veces.
  if v_vend is not null then
    for r in
      select i.variante_id, sum(i.cantidad)::int as c
        from public.pedido_items i
       where i.id = any (v_vend)
       group by i.variante_id
       order by i.variante_id
    loop
      update public.inventario
         set stock_actual = stock_actual + r.c, stock_reservado = stock_reservado + r.c, actualizado_en = now()
       where variante_id = r.variante_id;
      insert into public.movimientos_inventario (variante_id, delta, motivo, pedido_id, nota)
      values (r.variante_id, r.c, 'ajuste', v_p.id, 'reposicion_cancelacion');
    end loop;
    update public.pedido_items set piezas_apartadas = cantidad where id = any (v_vend);
  end if;
  v_apartar := not exists (
    select 1
      from (select i.variante_id, sum(i.cantidad) as c
              from public.pedido_items i
             where i.id = any (v_items) and i.variante_id is not null
             group by i.variante_id) n
      join public.inventario inv on inv.variante_id = n.variante_id
     where inv.stock_actual - inv.stock_reservado < n.c);
  if v_apartar then
    for r in
      select i.variante_id, sum(i.cantidad)::int as c
        from public.pedido_items i
       where i.id = any (v_items) and i.variante_id is not null
       group by i.variante_id
       order by i.variante_id
    loop
      update public.inventario set stock_reservado = stock_reservado + r.c, actualizado_en = now()
       where variante_id = r.variante_id;
    end loop;
  end if;
  update public.pedido_items
     set cancelado_en = null, cancelacion_causa = null,
         piezas_apartadas = case when v_apartar then cantidad else 0 end,
         saldo_monto = round(precio_unitario * cantidad - anticipo_monto, 2)
   where id = any (v_items);

  -- Se reabre para que el comprobante del panel entre (3b lo inserta al volver).
  update public.pagos set cerrado_en = null, cerrado_motivo = null where id = p_pago_id;

  v_prev := current_setting('saskesita.aviso_especifico', true);
  perform set_config('saskesita.aviso_especifico', 'on', true);
  update public.pedidos
     set estado = 'preventa_anticipo', cancelado_en = null, cancelado_origen = null,
         motivo_cancelacion = null, cancelado_por = null, credito_devuelto = false,
         -- La guía de lo de existencia que puso el T14 del vencimiento: la preventa sale con la suya.
         guia_tracking = case when v_p.estado in ('enviado', 'en_reparto', 'entregado') then null
                              else guia_tracking end,
         -- El trigger 8 hace coalesce: sin esto, los 5 días hábiles (A.2) contarían desde la entrega vieja.
         entregado_en = null
   where id = v_p.id;
  perform set_config('saskesita.aviso_especifico', coalesce(v_prev, ''), true);

  return jsonb_build_object('ok', true, 'revertida', true,
                            'resultado', case when v_apartar then 'entregar' else 'sin_pieza' end);
end;
$$;
revoke all on function public._revertir_pena_preventa(uuid, date) from public, anon, authenticated, service_role;

-- ── 3d · D7 · Cancelar renglones de preventa (spec §9.5, §9.6; A.2, A.4) ─────

-- Núcleo sin rol. Causas: proveedor y retraso (panel) y revocacion (3e, cancelar
-- solo la preventa). Valida todo antes de escribir.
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
    perform public._caida_total(p_pedido_id, p_causa, p_motivo);
    return jsonb_build_object('ok', true, 'total', true, 'compensacion_id', null, 'convertidas', 0);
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
    perform public._caida_total(p_pedido_id, p_causa, p_motivo);
    -- Bolsa de la caída total (3b, mapa §3.2): sin lo que retuvo L2. Después de _caida_total
    -- es idempotente (las ofertas de retraso ya quedaron sin efecto) y Bp no cambia.
    select * into b from public._bolsa_caida(p_pedido_id);
    if b.bp > 0 then
      v_comp := public._crear_compensacion(p_pedido_id, p_causa, array['reembolso', 'credito'],
                  b.bp, 0, null, v_u, 'esperando_eleccion', p_motivo);
    end if;
  else
    if v_u is not null then
      select * into b from public._bolsa(p_pedido_id);
      v_dp := least(v_v, b.bp);
      v_ds := least(v_v - v_dp, b.bs);
      if v_dp + v_ds > 0 then
        v_comp := public._crear_compensacion(p_pedido_id, p_causa, array['reembolso', 'credito'],
                    v_dp, v_ds, null, v_u, 'esperando_eleccion', p_motivo);
      end if;
    end if;

    if not exists (select 1 from public.pedido_items i
                    where i.pedido_id = p_pedido_id and i.es_preventa and i.cancelado_en is null) then
      -- T12: solo queda lo de existencia, que ya está pagado.
      update public.pagos set cerrado_en = now(), cerrado_motivo = 'sistema'
       where pedido_id = p_pedido_id and concepto = 'saldo' and estado = 'pendiente' and cerrado_en is null;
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
        -- Ya estaba lista: el saldo baja; si queda en 0, se liquida sola.
        update public.pagos set monto = v_saldo where id = v_pago;
        if v_saldo = 0 then
          perform public._aprobar_saldo_preventa(v_pago);
        end if;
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

-- [P administradora] Siempre disponible; la bandera bono_activo solo decide el bono.
create or replace function public.cancelar_preventa_renglones(
  p_pedido_id uuid, p_item_ids uuid[], p_causa text, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_causa is null or p_causa not in ('proveedor', 'retraso')
     or char_length(btrim(coalesce(p_motivo, ''))) < 5 then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  return public._cancelar_renglones_preventa(p_pedido_id, p_item_ids, p_causa, btrim(p_motivo));
end;
$$;
revoke all on function public.cancelar_preventa_renglones(uuid, uuid[], text, text) from public, anon, authenticated;
grant execute on function public.cancelar_preventa_renglones(uuid, uuid[], text, text) to authenticated;

-- ── 3d · D8 · Retraso de más de 90 días (spec §3.7, §9.7; A.5 COH-15) ────────

-- Cron (job resumen-retrasos-saskesita, 3f). Solo con detector_retraso_activo.
-- Quien eligió «Prefiero esperar» queda fuera (decisión 12). Una propuesta por
-- pedido; sale sola a los 3 días hábiles (programar_recordatorios, 3f).
create or replace function public.detectar_preventas_retrasadas()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hoy  date := (now() at time zone 'America/Mexico_City')::date;
  v_dias int := public._plazo('retraso_dias')::int;
  v_n    int := 0;
  v_ids  uuid[];
  v_v    numeric;
  v_dp   numeric;
  v_ds   numeric;
  v_comp uuid;
  b      record;
  r      record;
begin
  if not coalesce((public._config('compensaciones_preventa') ->> 'detector_retraso_activo')::boolean, false) then
    return 0;
  end if;

  for r in
    select pe.id
      from public.pedidos pe
     where pe.estado = 'preventa_anticipo' and pe.preventa_lista_en is null
       and exists (select 1 from public.pagos g
                    where g.pedido_id = pe.id and g.concepto in ('anticipo', 'completo') and g.estado = 'aprobado')
       and exists (select 1 from public.pedido_items i
                    where i.pedido_id = pe.id and i.es_preventa and i.cancelado_en is null
                      and i.llegada_registrada_en is null and i.llegada_prometida + v_dias < v_hoy
                      and i.retraso_ofrecido_en is null and i.espera_elegida_en is null)
     order by pe.creado_en
       for update of pe skip locked
  loop
    begin
      select array_agg(i.id order by i.id), coalesce(sum(i.anticipo_monto), 0) into v_ids, v_v
        from public.pedido_items i
       where i.pedido_id = r.id and i.es_preventa and i.cancelado_en is null
         and i.llegada_registrada_en is null and i.llegada_prometida + v_dias < v_hoy
         and i.retraso_ofrecido_en is null and i.espera_elegida_en is null
         and not exists (select 1 from public.compensacion_renglones cr where cr.pedido_item_id = i.id);
      if v_ids is null then continue; end if;

      select * into b from public._bolsa(r.id);
      v_dp := least(v_v, b.bp);
      v_ds := least(v_v - v_dp, b.bs);
      if v_dp + v_ds > 0 then
        v_comp := public._crear_compensacion(r.id, 'retraso', array['reembolso', 'credito', 'esperar'],
                    v_dp, v_ds, null, v_ids, 'propuesta', 'Retraso de más de 90 días');
        update public.compensaciones set propuesta_en = now() where id = v_comp;
        v_n := v_n + 1;
      end if;
      update public.pedido_items set retraso_ofrecido_en = now() where id = any (v_ids);
    exception when others then
      insert into public.procesos_incidencias (proceso, pedido_id, error, creado_en)
      values ('detectar_preventas_retrasadas', r.id, sqlerrm, now());
    end;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.detectar_preventas_retrasadas() from public, anon, authenticated;

-- [P administradora] Confirma las propuestas: se ofrecen ya a la clienta.
create or replace function public.confirmar_ofertas_retraso(p_ids uuid[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n int := 0;
  r   record;
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  for r in
    select c.id, c.pedido_id
      from public.compensaciones c
     where c.id = any (coalesce(p_ids, '{}')) and c.causa = 'retraso' and c.estado = 'propuesta'
     order by c.pedido_id, c.id
  loop
    perform 1 from public.pedidos where id = r.pedido_id for update;
    update public.compensaciones set estado = 'esperando_eleccion', actualizado_en = now()
     where id = r.id and estado = 'propuesta';
    if found then
      perform public._encolar_aviso(r.pedido_id, 'compensacion_ofrecida', 'clienta',
                jsonb_build_object('compensacion_id', r.id), 'comp_of:' || r.id, now() + interval '7 days');
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.confirmar_ofertas_retraso(uuid[]) from public, anon, authenticated;
grant execute on function public.confirmar_ofertas_retraso(uuid[]) to authenticated;

-- [P administradora] Descarta una propuesta con un motivo de lista cerrada (A.5).
-- «sí viene, con fecha» exige que cambiar_fecha_estimada (fase 5) o el panel ya
-- movieran la fecha a un mes futuro posterior a la llegada prometida.
create or replace function public.descartar_oferta_retraso(p_id uuid, p_motivo text, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c     public.compensaciones;
  v_hoy date := (now() at time zone 'America/Mexico_City')::date;
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_motivo is null or p_motivo not in ('ya_llego', 'si_viene_con_fecha')
     or char_length(btrim(coalesce(p_nota, ''))) < 5 then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  select * into c from public.compensaciones where id = p_id;
  if not found or c.causa <> 'retraso' then raise exception 'OFERTA_NO_DESCARTABLE'; end if;
  perform 1 from public.pedidos where id = c.pedido_id for update;
  select * into c from public.compensaciones where id = p_id for update;
  if c.estado = 'sin_efecto' then
    return jsonb_build_object('ok', true, 'ya_descartada', true);
  end if;
  if c.estado <> 'propuesta' then raise exception 'OFERTA_NO_DESCARTABLE'; end if;

  if p_motivo = 'si_viene_con_fecha'
     and exists (select 1
                   from public.pedido_items i
                   left join public.variantes v on v.id = i.variante_id
                   left join public.productos pr on pr.id = v.producto_id
                  where i.id = any (c.pedido_item_ids)
                    and (pr.fecha_estimada_llegada is null or pr.fecha_estimada_llegada < v_hoy
                         or public._fin_de_mes(pr.fecha_estimada_llegada) <= i.llegada_prometida)) then
    raise exception 'FECHA_NO_MOVIDA';
  end if;

  update public.compensaciones
     set estado = 'sin_efecto', descarte_motivo = p_motivo, nota = btrim(p_nota), actualizado_en = now()
   where id = p_id;
  delete from public.compensacion_renglones where compensacion_id = p_id;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.descartar_oferta_retraso(uuid, text, text) from public, anon, authenticated;
grant execute on function public.descartar_oferta_retraso(uuid, text, text) to authenticated;

-- ── 3d · D9 · Mixto con la preventa atrasada (A.1.1, decisión 7) ─────────────

-- Un solo cargo envio_extra vivo por pedido: lo garantiza uq_pagos_envio_extra_pendiente (3a, §A).

-- Crea el cargo del envío aparte de lo de existencia (idempotente). Revalida la
-- condición con el pedido bloqueado. Se paga por transferencia con comprobante.
create or replace function public._crear_cargo_envio_extra(p_pedido_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p      public.pedidos;
  v_g      public.pagos;
  v_hoy    date := (now() at time zone 'America/Mexico_City')::date;
  v_piezas int;
  v_paga   boolean;
  v_monto  numeric;
  v_vence  timestamptz;
  v_id     uuid;
begin
  -- Orden de locks: pagos (por id) → pedido.
  perform 1 from public.pagos where pedido_id = p_pedido_id order by id for update;
  select * into v_p from public.pedidos where id = p_pedido_id for update;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;

  -- Con la preventa ya lista el saldo toma el lugar del cargo: no conviven (3c·10,
  -- _pago_vigente solo muestra uno) y un cargo que quedó pendiente no se vuelve a ofrecer.
  if v_p.preventa_lista_en is not null then raise exception 'MIXTO_NO_ATRASADO'; end if;

  -- Un cargo vencido sin pagar (y sin ronda) se cierra: el pedido sigue vivo.
  update public.pagos pg
     set cerrado_en = now(), cerrado_motivo = 'envio_extra_vencido'
   where pg.pedido_id = p_pedido_id and pg.concepto = 'envio_extra' and pg.estado = 'pendiente'
     and pg.cerrado_en is null and pg.vence_en < now()
     and not exists (select 1 from public.comprobantes c
                      where c.pago_id = pg.id and c.estado_revision = 'en_revision');

  select * into v_g
    from public.pagos
   where pedido_id = p_pedido_id and concepto = 'envio_extra'
     and (estado = 'aprobado' or (estado = 'pendiente' and cerrado_en is null))
   order by creado_en desc
   limit 1;
  if found then
    return jsonb_build_object('ok', true, 'ya_existe', true, 'pago_id', v_g.id, 'monto', v_g.monto,
                              'vence_en', v_g.vence_en, 'aprobado', v_g.estado = 'aprobado');
  end if;

  if v_p.estado <> 'preventa_anticipo'
     or v_p.existencia_lista_envio_en is not null or v_p.existencia_enviada_en is not null
     or not exists (select 1 from public.pedido_items i
                     where i.pedido_id = p_pedido_id and not i.es_preventa and i.cancelado_en is null)
     or not exists (select 1 from public.pedido_items i
                     where i.pedido_id = p_pedido_id and i.es_preventa and i.cancelado_en is null
                       and i.llegada_registrada_en is null and i.llegada_prometida < v_hoy) then
    raise exception 'MIXTO_NO_ATRASADO';
  end if;

  select coalesce(sum(cantidad), 0)::int into v_piezas
    from public.pedido_items
   where pedido_id = p_pedido_id and not es_preventa and cancelado_en is null;
  -- Variante de respaldo (pregunta 19 del borrador): la tienda absorbe el envío.
  v_paga := coalesce((public._config('plazos') ->> 'envio_extra_lo_paga_clienta')::boolean, true);
  v_monto := case when not v_paga or v_p.paqueteria is null then 0
                  else public._tarifa_envio(v_p.paqueteria, v_piezas) end;
  v_vence := now() + interval '48 hours';

  insert into public.pagos (pedido_id, tipo, monto, estado, concepto, vence_en)
  values (p_pedido_id, 'transferencia_manual', v_monto, 'pendiente', 'envio_extra', v_vence)
  returning id into v_id;

  if v_monto = 0 then
    perform public._aprobar_pago_sin_monto(v_id);  -- trg_pagos_envio_extra_aprobado lo deja listo
  else
    perform public._encolar_aviso(p_pedido_id, 'envio_extra_pendiente', 'clienta',
              jsonb_build_object('pago_id', v_id, 'monto', v_monto, 'vence_en', v_vence),
              'extra:' || v_id, v_vence);
  end if;
  return jsonb_build_object('ok', true, 'pago_id', v_id, 'monto', v_monto, 'vence_en', v_vence,
                            'aprobado', v_monto = 0);
end;
$$;
revoke all on function public._crear_cargo_envio_extra(uuid) from public, anon, authenticated, service_role;

-- Al aprobarse un envio_extra (por cualquier vía): si la preventa sigue sin
-- llegar, lo de existencia queda listo para Logística; si ya llegó o el pedido
-- ya no espera la preventa, el envío aparte no se presta y se compensa.
create or replace function public._envio_extra_aprobado()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.pedidos pe
              where pe.id = new.pedido_id and pe.estado in ('preventa_anticipo', 'por_validar')
                and pe.preventa_lista_en is null and pe.existencia_enviada_en is null) then
    update public.pedidos set existencia_lista_envio_en = coalesce(existencia_lista_envio_en, now())
     where id = new.pedido_id;
  else
    perform public._cerrar_envio_extra(new.pedido_id);
  end if;
  return null;
end;
$$;
revoke all on function public._envio_extra_aprobado() from public, anon, authenticated, service_role;

drop trigger if exists trg_pagos_envio_extra_aprobado on public.pagos;
create trigger trg_pagos_envio_extra_aprobado
  after update of estado on public.pagos
  for each row
  when (new.concepto = 'envio_extra' and old.estado = 'pendiente' and new.estado = 'aprobado')
  execute function public._envio_extra_aprobado();

-- I8 con su excepción (A.1.1): lo de existencia solo queda «listo para enviar»
-- mientras la preventa no llega y el pedido la espera. aprobar_revision (3b) lo
-- fija DESPUÉS de aprobar el cargo; si la preventa ya llegó, el trigger de arriba
-- ya compensó el envío aparte (envio_no_prestado) y esto no debe reabrirlo.
create or replace function public._pedidos_existencia_lista()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.existencia_lista_envio_en is not null and old.existencia_lista_envio_en is null
     and (new.preventa_lista_en is not null or new.existencia_enviada_en is not null
          or new.estado not in ('preventa_anticipo', 'por_validar')) then
    new.existencia_lista_envio_en := null;
  end if;
  return new;
end;
$$;
revoke all on function public._pedidos_existencia_lista() from public, anon, authenticated, service_role;

drop trigger if exists trg_pedidos_existencia_lista on public.pedidos;
create trigger trg_pedidos_existencia_lista
  before update of existencia_lista_envio_en on public.pedidos
  for each row execute function public._pedidos_existencia_lista();

-- [S] La clienta pide desde «Mi pedido» que se le mande ya lo de existencia.
create or replace function public.pedir_envio_existencia(p_numero text, p_token text, p_auth_uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido uuid;
begin
  perform public._solo_servidor();
  select a.pedido_id into v_pedido from public._acceso_pedido(p_numero, p_token, p_auth_uid) a limit 1;
  if v_pedido is null then
    return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
  end if;
  begin
    return public._crear_cargo_envio_extra(v_pedido);
  exception when raise_exception then
    return jsonb_build_object('ok', false, 'error', sqlerrm);
  end;
end;
$$;
revoke all on function public.pedir_envio_existencia(text, text, uuid) from public, anon, authenticated;
grant execute on function public.pedir_envio_existencia(text, text, uuid) to service_role;

-- [P administradora, auxiliar] Lo pidió por correo o WhatsApp: la fecha del
-- mensaje (no futura) y la nota quedan en la bitácora.
create or replace function public.enviar_existencia_mixto(
  p_pedido_id uuid, p_origen text, p_avisado_en timestamptz, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_res jsonb;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_origen is null or p_origen not in ('correo', 'whatsapp')
     or char_length(btrim(coalesce(p_nota, ''))) < 5 then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  if p_avisado_en is null or p_avisado_en > now() then
    raise exception 'AVISO_FUTURO';
  end if;
  v_res := public._crear_cargo_envio_extra(p_pedido_id);
  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues, actor_auth_uid)
  values ('pedidos', p_pedido_id, 'PEDIR_ENVIO_EXISTENCIA', null,
          jsonb_build_object('origen', p_origen, 'avisado_en', p_avisado_en, 'nota', btrim(p_nota),
                             'pago_id', v_res ->> 'pago_id'),
          auth.uid());
  return v_res;
end;
$$;
revoke all on function public.enviar_existencia_mixto(uuid, text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.enviar_existencia_mixto(uuid, text, timestamptz, text) to authenticated;

-- [P administradora, auxiliar] Logística manda lo de existencia con su guía
-- propia. Solo con el envío extra pagado; el pedido sigue en preventa_anticipo.
create or replace function public.enviar_lo_de_existencia(
  p_pedido_id uuid, p_paqueteria public.paqueteria, p_guia text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p public.pedidos;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_paqueteria is null or char_length(btrim(coalesce(p_guia, ''))) < 5 then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  select * into v_p from public.pedidos where id = p_pedido_id for update;
  if not found then raise exception 'PEDIDO_INEXISTENTE'; end if;
  if v_p.existencia_enviada_en is not null then
    return jsonb_build_object('ok', true, 'ya_enviado', true, 'guia', v_p.guia_existencia);
  end if;
  if v_p.existencia_lista_envio_en is null or v_p.estado <> 'preventa_anticipo' then
    raise exception 'EXISTENCIA_NO_LISTA';
  end if;

  update public.pedidos set guia_existencia = btrim(p_guia), existencia_enviada_en = now()
   where id = p_pedido_id;
  perform public._encolar_aviso(p_pedido_id, 'existencia_enviada', 'clienta',
            jsonb_build_object('paqueteria', p_paqueteria), 'exist:' || p_pedido_id, now() + interval '48 hours');
  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues, actor_auth_uid)
  values ('pedidos', p_pedido_id, 'ENVIAR_EXISTENCIA', null,
          jsonb_build_object('paqueteria', p_paqueteria, 'guia', btrim(p_guia)), auth.uid());
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.enviar_lo_de_existencia(uuid, public.paqueteria, text) from public, anon, authenticated;
grant execute on function public.enviar_lo_de_existencia(uuid, public.paqueteria, text) to authenticated;

-- ── 3d · D10 · «Mi pedido» del mixto atrasado (A.1.1) ────────────────────────

-- Redefine el stub de §C. Sigue stable y sin escrituras (mi_pedido es stable).
create or replace function public._mi_pedido_mixto(p_pedido_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when pe.estado = 'preventa_anticipo' and pe.existencia_enviada_en is null
            and exists (select 1 from public.pedido_items i
                         where i.pedido_id = pe.id and not i.es_preventa and i.cancelado_en is null)
            and (pe.existencia_lista_envio_en is not null
                 or exists (select 1 from public.pedido_items i
                             where i.pedido_id = pe.id and i.es_preventa and i.cancelado_en is null
                               and i.llegada_registrada_en is null
                               and i.llegada_prometida < (now() at time zone 'America/Mexico_City')::date))
           then jsonb_build_object(
             'costo_envio_extra',
               case when not coalesce((public._config('plazos') ->> 'envio_extra_lo_paga_clienta')::boolean, true)
                         or pe.paqueteria is null then 0
                    else public._tarifa_envio(pe.paqueteria,
                           (select coalesce(sum(i.cantidad), 0)::int from public.pedido_items i
                             where i.pedido_id = pe.id and not i.es_preventa and i.cancelado_en is null))
               end,
             'cargo',
               (select jsonb_build_object('monto', g.monto, 'vence_en', g.vence_en, 'estado', g.estado)
                  from public.pagos g
                 where g.pedido_id = pe.id and g.concepto = 'envio_extra'
                   and (g.estado = 'aprobado' or (g.estado = 'pendiente' and g.cerrado_en is null))
                 order by g.creado_en desc
                 limit 1))
         end
    from public.pedidos pe
   where pe.id = p_pedido_id;
$$;
revoke all on function public._mi_pedido_mixto(uuid) from public, anon, authenticated, service_role;

-- <<< 0036 §D





-- >>> 0036 §E compensaciones y L1 (3e)
-- ════════════════════════════════════════════════════════════════════════════
-- E1 · Utilidades de 3e: bloqueo, opciones de devolución, ventana L1 y códigos
-- ════════════════════════════════════════════════════════════════════════════

-- Bloquea en el orden de §3.1 (pagos → pedido) y devuelve el pedido.
create or replace function public._bloquear_pedido(p_pedido_id uuid)
returns public.pedidos
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.pedidos;
begin
  perform 1 from public.pagos where pedido_id = p_pedido_id order by id for update;
  select * into v from public.pedidos where id = p_pedido_id for update;
  return v;
end;
$$;
revoke all on function public._bloquear_pedido(uuid) from public, anon, authenticated, service_role;

-- LFPC 92: se devuelve por la misma vía; en contra entrega pagada en efectivo se ofrece efectivo.
create or replace function public._opciones_devolucion(p_pedido_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when exists (select 1
                          from public.pagos pg
                          join public.pedidos p on p.id = pg.pedido_id
                         where pg.pedido_id = p_pedido_id
                           and p.metodo_pago = 'contra_entrega'
                           and pg.tipo = 'contra_entrega'
                           and pg.estado = 'aprobado'
                           and pg.monto > 0)
             then array['efectivo', 'reembolso', 'credito']
           else array['reembolso', 'credito']
         end;
$$;
revoke all on function public._opciones_devolucion(uuid) from public, anon, authenticated, service_role;

-- L1 (LFPC 56): 5 días hábiles después de recibir; el día de la entrega no cuenta.
-- Fijo por ley: es el mismo 5 que publica obtener_config_publica (devolucion_dias_habiles).
create or replace function public._devolver_hasta(p_entregado_en timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_entregado_en is not null then public._mas_dias_habiles(p_entregado_en, 5) end;
$$;
revoke all on function public._devolver_hasta(timestamptz) from public, anon, authenticated, service_role;

-- Códigos de 6 dígitos de cancelar_compra y confirmar_compensacion: envoltorios de los helpers
-- de 3c (_emitir_codigo y _consumir_codigo, §C; enmienda 1 de 3c). Mismos topes: 3 por hora y
-- 10 al día por pedido y propósito, 15 min, 5 intentos.
create or replace function public._emitir_codigo_pedido(
  p_pedido_id uuid, p_proposito text, p_contexto_hash bytea)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v jsonb := public._emitir_codigo(p_pedido_id, p_proposito, p_contexto_hash);
begin
  -- 3c calla el motivo (anti-enumeración en «recuperar enlace»); aquí ya hay acceso al pedido.
  if not coalesce((v ->> 'enviar')::boolean, false) then
    return jsonb_build_object('enviar', false, 'error', 'DEMASIADOS_INTENTOS');
  end if;
  return v;
end;
$$;
revoke all on function public._emitir_codigo_pedido(uuid, text, bytea) from public, anon, authenticated, service_role;

-- Canjea el código vigente más reciente. Devuelve su creado_en (la hora del aviso, COH-11) o null.
-- Cada fallo cuenta; al 5.º el código queda invalidado. Quien llama devuelve {ok:false} (no raise)
-- para que el contador se guarde.
create or replace function public._canjear_codigo_pedido(
  p_pedido_id uuid, p_proposito text, p_codigo text, p_contexto_hash bytea)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- En una variable y no en un WHERE: _consumir_codigo escribe y debe correr una sola vez.
  v_id uuid := public._consumir_codigo(p_pedido_id, p_proposito, btrim(p_codigo), p_contexto_hash);
begin
  return (select ca.creado_en from public.codigos_acceso ca where ca.id = v_id);
end;
$$;
revoke all on function public._canjear_codigo_pedido(uuid, text, text, bytea) from public, anon, authenticated, service_role;

-- [S] «Cancelar mi compra» / «Quiero devolverlo» por enlace: manda un código al correo del pedido.
-- Su creado_en es la hora del aviso (COH-11).
create or replace function public.solicitar_codigo_cancelacion(p_numero text, p_token text, p_auth_uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acc    record;
  v_estado public.estado_pedido;
begin
  perform public._solo_servidor();
  select * into v_acc from public._acceso_pedido(p_numero, p_token, p_auth_uid);
  if not found then
    return jsonb_build_object('enviar', false, 'error', 'SIN_ACCESO');
  end if;
  select estado into v_estado from public.pedidos where id = v_acc.pedido_id;
  if v_estado = 'cancelado' then
    return jsonb_build_object('enviar', false, 'error', 'PEDIDO_CERRADO');
  end if;
  return public._emitir_codigo_pedido(v_acc.pedido_id, 'cancelar_compra', null);
end;
$$;
revoke all on function public.solicitar_codigo_cancelacion(text, text, uuid) from public, anon, authenticated;
grant execute on function public.solicitar_codigo_cancelacion(text, text, uuid) to service_role;

-- ════════════════════════════════════════════════════════════════════════════
-- E2 · _cancelar_pedido_interno (A.2): como cancelar_pedido, sin es_admin()
-- ════════════════════════════════════════════════════════════════════════════
-- cancelar_pedido empieza con es_admin() (0034:579) y falla desde service role, y
-- _caida_total la llama. Este núcleo copia su lógica (con ORDER BY en el inventario),
-- agrega el caso Ks > 0 de _caida_total y fija el origen. Quien llama ya bloqueó el pedido.
create or replace function public._cancelar_pedido_interno(p_pedido_id uuid, p_origen text, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v          public.pedidos;
  v_sostiene boolean;
  v_parcial  boolean;
  b          record;
  r          record;
begin
  select * into v from public.pedidos where id = p_pedido_id for update;
  if not found then
    raise exception 'PEDIDO_INEXISTENTE';
  end if;
  if v.estado = 'cancelado' then
    return;
  end if;

  -- Como _caida_total (3b): con saldo ya comprometido en compensaciones vivas (Ks > 0) o
  -- retenido por L2 (rs > 0), reponer_credito_pedido devolvería S completo. Se marca antes y
  -- abajo se repone a mano lo que reponer ya no hará: el uso del cupón y bs = S − Ks − Sr − rs.
  -- _bolsa_caida (3b, mapa §3.2) deja además sin efecto las ofertas de retraso vivas.
  select * into b from public._bolsa_caida(p_pedido_id);
  v_parcial := (b.ks > 0 or b.rs > 0) and not v.credito_devuelto;
  if v_parcial then
    update public.pedidos set credito_devuelto = true where id = p_pedido_id;
  end if;

  -- Reserva: la regla de 0034:590-593, más la contra entrega de legado en logística sin pago (I4).
  v_sostiene := (v.estado in ('pendiente_pago', 'por_validar', 'preventa_anticipo')
                 or (v.metodo_pago = 'contra_entrega' and v.estado in ('en_preparacion', 'enviado', 'en_reparto')))
                and not exists (select 1 from public.pagos
                                 where pedido_id = p_pedido_id and estado in ('aprobado', 'rechazado'));
  if v_sostiene then
    for r in select variante_id, sum(cantidad)::int as cantidad
               from public.pedido_items
              where pedido_id = p_pedido_id and not es_preventa and variante_id is not null
              group by variante_id
              order by variante_id
    loop
      perform 1 from public.inventario where variante_id = r.variante_id for update;
      update public.inventario
         set stock_reservado = greatest(0, stock_reservado - r.cantidad), actualizado_en = now()
       where variante_id = r.variante_id;
    end loop;
  end if;

  -- Repone lo vendido (neto venta_web menos reposiciones previas), como cancelar_pedido.
  for r in
    select mi.variante_id,
           -sum(mi.delta) filter (where mi.motivo = 'venta_web')
             - coalesce(sum(mi.delta) filter (where mi.motivo = 'ajuste'
                 and mi.nota = 'reposicion_cancelacion'), 0) as a_reponer
      from public.movimientos_inventario mi
     where mi.pedido_id = p_pedido_id and mi.variante_id is not null
     group by mi.variante_id
     order by mi.variante_id
  loop
    if coalesce(r.a_reponer, 0) > 0 then
      perform 1 from public.inventario where variante_id = r.variante_id for update;
      update public.inventario
         set stock_actual = stock_actual + r.a_reponer, actualizado_en = now()
       where variante_id = r.variante_id;
      insert into public.movimientos_inventario (variante_id, delta, motivo, pedido_id, nota)
      values (r.variante_id, r.a_reponer, 'ajuste', p_pedido_id, 'reposicion_cancelacion');
    end if;
  end loop;

  perform public.reponer_credito_pedido(p_pedido_id);
  if v_parcial then
    if v.cupon_id is not null then
      update public.cupones set usos_actuales = greatest(0, usos_actuales - 1) where id = v.cupon_id;
    end if;
    if b.bs > 0 and v.cliente_id is not null then
      insert into public.saldos_a_favor (cliente_id, monto, origen, estado, pedido_origen_id)
      values (v.cliente_id, b.bs, 'otro', 'disponible', p_pedido_id);
    end if;
  end if;

  perform set_config('saskesita.aviso_especifico', 'on', true);
  update public.pedidos
     set estado = 'cancelado',
         motivo_cancelacion = nullif(btrim(coalesce(p_motivo, '')), ''),
         cancelado_por = auth.uid(),
         cancelado_en = now(),
         cancelado_origen = p_origen
   where id = p_pedido_id;
end;
$$;
revoke all on function public._cancelar_pedido_interno(uuid, text, text) from public, anon, authenticated, service_role;

-- ════════════════════════════════════════════════════════════════════════════
-- E3 · L1 «Cancelar mi compra» (A.2): núcleo y RPC de la clienta
-- ════════════════════════════════════════════════════════════════════════════

-- Idempotencia: si la clienta ya canceló eso, devuelve el mismo resultado.
create or replace function public._cancelacion_ya_hecha(p_pedido_id uuid, p_item_ids uuid[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when p_item_ids is null and p.estado = 'cancelado' and p.cancelado_origen = 'clienta' then
             jsonb_build_object('ok', true, 'ya_cancelado', true, 'total', true, 'estado', 'cancelado',
               'compensacion_id', (select c.id from public.compensaciones c
                                    where c.pedido_id = p.id and c.causa = 'revocacion'
                                    order by c.creado_en limit 1))
           when p_item_ids is not null and cardinality(p_item_ids) > 0
                and not exists (select 1 from unnest(p_item_ids) as x(id)
                                 where not exists (select 1 from public.pedido_items i
                                                    where i.id = x.id and i.pedido_id = p.id
                                                      and i.cancelacion_causa = 'revocacion')) then
             jsonb_build_object('ok', true, 'ya_cancelado', true, 'total', false, 'estado', p.estado,
               'compensacion_id', (select cr.compensacion_id from public.compensacion_renglones cr
                                    where cr.pedido_item_id = p_item_ids[1]))
         end
    from public.pedidos p
   where p.id = p_pedido_id;
$$;
revoke all on function public._cancelacion_ya_hecha(uuid, uuid[]) from public, anon, authenticated, service_role;

-- Solo la preventa (decisión 3, COH-04): reutiliza la cancelación de renglones de 3d con causa
-- revocacion. El núcleo ya validó que son preventas activas en preventa_anticipo; 3d deja sin
-- efecto sus ofertas de retraso (con revocacion nunca las convierte) y reparte §9.6 sin bono.
create or replace function public._cancelacion_clienta_parcial(p_pedido_id uuid, p_item_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_res jsonb;
begin
  v_res := public._cancelar_renglones_preventa(p_pedido_id, p_item_ids, 'revocacion',
                                                'La clienta canceló su preventa');
  if coalesce((v_res ->> 'ok')::boolean, true) = false then
    -- raise y no return: deshace también lo que el núcleo ya escribió.
    raise exception '%', coalesce(v_res ->> 'error', 'SOLO_PREVENTA_CANCELABLE');
  end if;
  -- fase 5: repartir_fila
  return jsonb_build_object('ok', true, 'compensacion_id',
    (select cr.compensacion_id from public.compensacion_renglones cr where cr.pedido_item_id = p_item_ids[1]));
end;
$$;
revoke all on function public._cancelacion_clienta_parcial(uuid, uuid[]) from public, anon, authenticated, service_role;

-- Núcleo de L1, compartido por la clienta y el panel. Quien llama ya bloqueó pagos y pedido,
-- revisó el acceso (o el rol) y fijó la hora del aviso. Errores de negocio antes de escribir.
create or replace function public._cancelacion_clienta(
  p_pedido_id uuid, p_avisado_en timestamptz, p_item_ids uuid[], p_constancia jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v        public.pedidos;
  v_limite timestamptz;
  v_total  boolean := p_item_ids is null;
  v_comp   uuid;
  v_res    jsonb;
  b        record;
  v_extra  numeric := 0;
  v_sufijo text := '';
begin
  select * into v from public.pedidos where id = p_pedido_id for update;
  if v.estado not in ('pendiente_pago', 'por_validar', 'preventa_anticipo', 'pagado', 'en_preparacion') then
    return jsonb_build_object('ok', false, 'error', 'PEDIDO_CERRADO');
  end if;

  -- T&C 8.1: en preventa, el 100 % dura hasta el último día de gracia; después aplica L2.
  select max(pg.vence_en + make_interval(days => coalesce(public._plazo('gracia_liquidar_dias'), 3)::int))
    into v_limite
    from public.pagos pg
   where pg.pedido_id = p_pedido_id and pg.concepto = 'saldo' and pg.estado = 'pendiente'
     and pg.cerrado_en is null and pg.vence_en is not null;
  if v_limite is not null and p_avisado_en > v_limite then
    return jsonb_build_object('ok', false, 'error', 'FUERA_DE_PLAZO');
  end if;

  if not v_total then
    if exists (select 1 from unnest(p_item_ids) as x(id)
                where not exists (select 1 from public.pedido_items i
                                   where i.id = x.id and i.pedido_id = p_pedido_id
                                     and i.es_preventa and i.cancelado_en is null)) then
      return jsonb_build_object('ok', false, 'error', 'SOLO_PREVENTA_CANCELABLE');
    end if;
    -- Si esos renglones son todo lo que queda activo, es la cancelación del pedido completo.
    v_total := not exists (select 1 from public.pedido_items i
                            where i.pedido_id = p_pedido_id and i.cancelado_en is null
                              and not (i.id = any (p_item_ids)));
    -- Antes del anticipo verificado, cancelar una parte exigiría rehacer el pago inicial.
    if not v_total and v.estado <> 'preventa_anticipo' then
      return jsonb_build_object('ok', false, 'error', 'SOLO_PREVENTA_CANCELABLE');
    end if;
  end if;

  -- Decisión 7 (verificación cruzada): si lo de existencia ya salió, solo se cancela la
  -- preventa; esas piezas se devuelven con «Quiero devolverlo» cuando lleguen. Si ya se
  -- devolvió todo (o la reversa de la pena dejó el pedido en preventa_anticipo), solo quedan
  -- renglones de preventa y el pedido completo sí se cancela (H5, n.º 3).
  if v_total and v.existencia_enviada_en is not null
     and exists (select 1 from public.pedido_items i
                  where i.pedido_id = p_pedido_id and i.cancelado_en is null and not i.es_preventa) then
    return jsonb_build_object('ok', false, 'error', 'SOLO_PREVENTA_CANCELABLE');
  end if;

  if v_total then
    -- A.2: antes de la revocación, las ofertas de retraso vivas quedan sin efecto. En la parcial
    -- lo hace _cancelar_renglones_preventa (3d) con causa revocacion, que además devuelve al
    -- detector los otros renglones de una oferta compartida (retraso_ofrecido_en = null).
    with sin_efecto as (
      update public.compensaciones c
         set estado = 'sin_efecto',
             nota = concat_ws(' · ', c.nota, 'Sin efecto: la clienta canceló'),
             actualizado_en = now()
       where c.pedido_id = p_pedido_id and c.causa = 'retraso'
         and c.estado in ('propuesta', 'esperando_eleccion')
      returning c.id)
    delete from public.compensacion_renglones cr using sin_efecto s where cr.compensacion_id = s.id;
    perform public._cancelar_pedido_interno(p_pedido_id, 'clienta', 'La clienta canceló su compra');
    -- A.2 (COH-11): la cancelación cuenta desde el aviso, no desde el clic.
    update public.pedidos set cancelado_en = least(p_avisado_en, now()) where id = p_pedido_id;
    -- fase 5: repartir_fila
    -- Cancelación total (3b, mapa §3.2): sin lo que retuvo L2. Después de cancelar es
    -- idempotente: las ofertas ya están sin efecto y Sr ya trae lo que se repuso.
    select * into b from public._bolsa_caida(p_pedido_id);
    -- A.1.1 (L1): el envío extra que sí se prestó no se devuelve en una revocación posterior,
    -- aunque se haya devuelto lo de existencia y el pedido completo se cancele después.
    if v.existencia_enviada_en is not null then
      select coalesce(sum(coalesce(g.monto_recibido, g.monto)), 0) into v_extra
        from public.pagos g
       where g.pedido_id = p_pedido_id and g.concepto = 'envio_extra' and g.estado = 'aprobado';
    end if;
    if b.bp - v_extra > 0 or b.bs > 0 then
      v_comp := public._crear_compensacion(p_pedido_id, 'revocacion', public._opciones_devolucion(p_pedido_id),
                                           greatest(b.bp - v_extra, 0), greatest(b.bs, 0));
    end if;
  else
    v_res := public._cancelacion_clienta_parcial(p_pedido_id, p_item_ids);
    v_comp := (v_res ->> 'compensacion_id')::uuid;
    v_sufijo := ':' || floor(extract(epoch from now()))::bigint;
  end if;

  if v_comp is not null and p_constancia is not null then
    update public.compensaciones set constancia = p_constancia where id = v_comp;
  end if;

  perform public._encolar_aviso(p_pedido_id, 'cancelaste_tu_compra', 'clienta',
    jsonb_strip_nulls(jsonb_build_object('compensacion_id', v_comp)),
    'cancelaste_tu_compra:' || p_pedido_id || v_sufijo, now() + interval '7 days');
  perform public._encolar_aviso(p_pedido_id, 'tienda_cancelacion_clienta', 'tienda',
    jsonb_strip_nulls(jsonb_build_object('compensacion_id', v_comp)),
    'cancel:' || p_pedido_id || v_sufijo, now() + interval '24 hours');

  return jsonb_build_object('ok', true, 'total', v_total, 'compensacion_id', v_comp,
    'estado', (select estado from public.pedidos where id = p_pedido_id));
end;
$$;
revoke all on function public._cancelacion_clienta(uuid, timestamptz, uuid[], jsonb) from public, anon, authenticated, service_role;

-- [S] «Cancelar mi compra». Por enlace exige el código; con la sesión de la dueña basta la sesión.
create or replace function public.cancelar_por_clienta(
  p_numero text, p_token text, p_auth_uid uuid, p_codigo text, p_item_ids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acc     record;
  v         public.pedidos;
  v_prev    jsonb;
  v_avisado timestamptz;
begin
  perform public._solo_servidor();
  p_item_ids := nullif(p_item_ids, '{}');
  select * into v_acc from public._acceso_pedido(p_numero, p_token, p_auth_uid);
  if not found then
    return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
  end if;

  v := public._bloquear_pedido(v_acc.pedido_id);
  v_prev := public._cancelacion_ya_hecha(v.id, p_item_ids);
  if v_prev is not null then
    return v_prev;
  end if;

  if v_acc.por_sesion and p_codigo is null then
    v_avisado := now();
  else
    v_avisado := public._canjear_codigo_pedido(v.id, 'cancelar_compra', p_codigo, null);
    if v_avisado is null then
      return jsonb_build_object('ok', false, 'error', 'CODIGO_INVALIDO');
    end if;
  end if;

  return public._cancelacion_clienta(v.id, v_avisado, p_item_ids, null);
end;
$$;
revoke all on function public.cancelar_por_clienta(text, text, uuid, text, uuid[]) from public, anon, authenticated;
grant execute on function public.cancelar_por_clienta(text, text, uuid, text, uuid[]) to service_role;

-- ════════════════════════════════════════════════════════════════════════════
-- E5 · L1 desde el panel (correo o WhatsApp; A.2, COH-10, COH-21)
-- ════════════════════════════════════════════════════════════════════════════
create or replace function public.cancelar_por_clienta_panel(
  p_pedido_id uuid, p_origen text, p_avisado_en timestamptz, p_telefono_coincide boolean,
  p_nota text, p_item_ids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v      public.pedidos;
  v_prev jsonb;
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_origen is null or p_origen not in ('correo', 'whatsapp') then
    return jsonb_build_object('ok', false, 'error', 'MOTIVO_INVALIDO');
  end if;
  if p_avisado_en is null or p_avisado_en > now() then
    return jsonb_build_object('ok', false, 'error', 'AVISO_FUTURO');
  end if;
  if not coalesce(p_telefono_coincide, false) then
    return jsonb_build_object('ok', false, 'error', 'TELEFONO_NO_COINCIDE');
  end if;
  if char_length(btrim(coalesce(p_nota, ''))) < 5 then
    return jsonb_build_object('ok', false, 'error', 'CONSTANCIA_REQUERIDA');
  end if;
  p_item_ids := nullif(p_item_ids, '{}');

  v := public._bloquear_pedido(p_pedido_id);
  if v.id is null then
    raise exception 'PEDIDO_INEXISTENTE';
  end if;
  v_prev := public._cancelacion_ya_hecha(v.id, p_item_ids);
  if v_prev is not null then
    return v_prev;
  end if;

  return public._cancelacion_clienta(v.id, p_avisado_en, p_item_ids,
    jsonb_build_object('medio', p_origen, 'fecha', p_avisado_en, 'telefono_coincide', true,
                       'nota', btrim(p_nota), 'registrado_por', auth.uid()));
end;
$$;
revoke all on function public.cancelar_por_clienta_panel(uuid, text, timestamptz, boolean, text, uuid[])
  from public, anon, authenticated;
grant execute on function public.cancelar_por_clienta_panel(uuid, text, timestamptz, boolean, text, uuid[])
  to authenticated;

-- ════════════════════════════════════════════════════════════════════════════
-- E6 · Después del envío: «Quiero devolverlo», «Ya lo recibí» y registro
-- (entregado_en al pasar a entregado lo fija trg_pedidos_origen_cancelacion de 3a)
-- ════════════════════════════════════════════════════════════════════════════

-- [S] «Quiero devolverlo» (A.2): en enviado, en_reparto o entregado dentro de 5 días hábiles.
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
begin
  perform public._solo_servidor();
  p_item_ids := nullif(p_item_ids, '{}');
  select * into v_acc from public._acceso_pedido(p_numero, p_token, p_auth_uid);
  if not found then
    return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
  end if;

  v := public._bloquear_pedido(v_acc.pedido_id);
  if v.estado not in ('enviado', 'en_reparto', 'entregado') then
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

  if v_acc.por_sesion and p_codigo is null then
    v_avisado := now();
  else
    v_avisado := public._canjear_codigo_pedido(v.id, 'cancelar_compra', p_codigo, null);
    if v_avisado is null then
      return jsonb_build_object('ok', false, 'error', 'CODIGO_INVALIDO');
    end if;
  end if;

  -- Sin entregado_en la ventana sigue abierta (COH-08).
  if v.entregado_en is not null and v_avisado > public._devolver_hasta(v.entregado_en) then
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

-- [S] «Ya lo recibí» (A.2): fija entregado_en si la dueña nunca marcó la entrega.
create or replace function public.confirmar_recibido(p_numero text, p_token text, p_auth_uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acc record;
  v     public.pedidos;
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

-- [P] Devolución o reclamación que llegó por correo o WhatsApp (A.2, decisión 11).
create or replace function public.registrar_devolucion_panel(
  p_pedido_id uuid, p_tipo text, p_origen text, p_avisado_en timestamptz, p_item_ids uuid[], p_nota text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v     public.pedidos;
  v_dev uuid;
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
  if v.estado not in ('enviado', 'en_reparto', 'entregado') then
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
    return v_dev;
  end if;

  if p_item_ids is not null and exists (
       select 1 from unnest(p_item_ids) as x(id)
        where not exists (select 1 from public.pedido_items i
                           where i.id = x.id and i.pedido_id = v.id and i.cancelado_en is null)) then
    raise exception 'OPCION_NO_DISPONIBLE';
  end if;
  if p_tipo = 'revocacion' and v.entregado_en is not null
     and p_avisado_en > public._devolver_hasta(v.entregado_en) then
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
  return v_dev;
end;
$$;
revoke all on function public.registrar_devolucion_panel(uuid, text, text, timestamptz, uuid[], text)
  from public, anon, authenticated;
grant execute on function public.registrar_devolucion_panel(uuid, text, text, timestamptz, uuid[], text)
  to authenticated;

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

-- ════════════════════════════════════════════════════════════════════════════
-- E7 · Devolución recibida (T20) y rechazo (A.2)
-- ════════════════════════════════════════════════════════════════════════════
create or replace function public.marcar_devolucion_recibida(
  p_devolucion_id uuid, p_nota text, p_punto_entrega text default null)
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
begin
  if not public.es_personal('{administradora,auxiliar}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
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
    return jsonb_build_object('ok', true, 'ya_recibida', true, 'estado', d.estado,
                              'compensacion_id', d.compensacion_id);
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

  select coalesce(array_agg(i.id order by i.id), '{}') into v_items
    from public.pedido_items i
   where i.pedido_id = v.id and i.cancelado_en is null
     and (d.pedido_item_ids is null or i.id = any (d.pedido_item_ids))
     and (not v_espera or not i.es_preventa);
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
  for r in select variante_id, sum(cantidad)::int as c
             from public.pedido_items
            where id = any (v_items) and variante_id is not null
            group by variante_id
            order by variante_id
  loop
    perform 1 from public.inventario where variante_id = r.variante_id for update;
    update public.inventario
       set stock_actual = stock_actual + r.c, actualizado_en = now()
     where variante_id = r.variante_id;
    insert into public.movimientos_inventario (variante_id, delta, motivo, pedido_id, usuario_admin_id, nota)
    values (r.variante_id, r.c, 'ajuste', v.id,
            (select ua.id from public.usuarios_admin ua where ua.auth_user_id = auth.uid() limit 1),
            'reposicion_cancelacion');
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
    select round(sum(i.precio_unitario * i.cantidad)
                 * coalesce(1 - coalesce(v.descuento, 0) / nullif(v.subtotal, 0), 1), 2)
      into v_valor
      from public.pedido_items i
     where i.id = any (v_items);
    select * into b from public._bolsa(v.id);
    v_dp := least(v_valor, greatest(b.bp, 0));
    v_ds := least(v_valor - v_dp, greatest(b.bs, 0));
    update public.pedido_items
       set cancelado_en = now(), cancelacion_causa = 'revocacion'
     where id = any (v_items);
  end if;

  if v_dp + v_ds > 0 then
    v_comp := public._crear_compensacion(v.id, 'revocacion', public._opciones_devolucion(v.id), v_dp, v_ds,
                                         null, case when v_full then null else v_items end);
    update public.compensaciones set devolucion_id = d.id where id = v_comp;
    update public.devoluciones set estado = 'compensada', compensacion_id = v_comp where id = d.id;
  end if;

  perform public._encolar_aviso(v.id, 'devolucion_recibida', 'clienta',
    jsonb_strip_nulls(jsonb_build_object('devolucion_id', d.id, 'compensacion_id', v_comp)),
    'devolucion_recibida:' || d.id, now() + interval '7 days');

  return jsonb_build_object('ok', true, 'estado', case when v_comp is null then 'recibida' else 'compensada' end,
                            'compensacion_id', v_comp, 'total', v_full);
end;
$$;
revoke all on function public.marcar_devolucion_recibida(uuid, text, text) from public, anon, authenticated;
grant execute on function public.marcar_devolucion_recibida(uuid, text, text) to authenticated;

-- [P] Rechazo con motivo de lista cerrada (NMX 5.2.1.4; a validar por el abogado).
create or replace function public.rechazar_devolucion(p_devolucion_id uuid, p_motivo text, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pid uuid;
  d     public.devoluciones;
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if p_motivo is null or p_motivo not in ('pieza_usada', 'incompleta', 'sin_empaque') then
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
  if d.estado not in ('solicitada', 'recibida') then
    return jsonb_build_object('ok', false, 'error', 'DEVOLUCION_NO_RECIBIBLE');
  end if;

  update public.devoluciones
     set estado = 'rechazada',
         motivo_rechazo = p_motivo,
         nota = concat_ws(' · ', nota, nullif(btrim(coalesce(p_nota, '')), ''))
   where id = d.id;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.rechazar_devolucion(uuid, text, text) from public, anon, authenticated;
grant execute on function public.rechazar_devolucion(uuid, text, text) to authenticated;

-- ════════════════════════════════════════════════════════════════════════════
-- E7b · Puntos tras la reversa de la pena (n.º 16, H4)
-- ════════════════════════════════════════════════════════════════════════════
-- Redefine la de §B (mapa §4.1). Otorga la diferencia entre lo que corresponde a la base
-- vigente y lo ya otorgado (neto de «Compra» menos «Cancelación»): con neto 0 se comporta
-- igual; pagado → en_preparacion → enviado no duplica, y tras la reversa de la pena, cuando la
-- preventa reactivada se liquida y el pedido vuelve a pagado, otorga solo los de la preventa.
-- La rama de cancelación no cambia.
create or replace function public.puntos_segun_estado_pedido()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_neto   int;
  v_puntos int;
  v_base   numeric;
begin
  if new.cliente_id is null or new.estado is not distinct from old.estado then
    return new;
  end if;

  select coalesce(sum(delta), 0)::int into v_neto
    from public.movimientos_puntos
   where pedido_id = new.id;

  if new.estado in ('pagado', 'en_preparacion', 'enviado', 'en_reparto', 'entregado')
     and not exists (select 1 from public.pagos pg
                      where pg.pedido_id = new.id and pg.estado = 'pendiente'
                        and pg.monto > 0 and pg.cerrado_en is null) then
    -- Los renglones cancelados no suman.
    select new.subtotal - coalesce(sum(i.precio_unitario * i.cantidad), 0) into v_base
      from public.pedido_items i
     where i.pedido_id = new.id and i.cancelado_en is not null;
    v_puntos := floor(greatest(v_base, 0) / 100)::int - greatest(v_neto, 0);
    if v_puntos > 0 then
      insert into public.cuenta_puntos as cp (cliente_id, puntos)
        values (new.cliente_id, v_puntos)
        on conflict (cliente_id) do update
          set puntos = cp.puntos + excluded.puntos,
              actualizado_en = now();
      insert into public.movimientos_puntos(cliente_id, delta, motivo, pedido_id)
        values (new.cliente_id, v_puntos, 'Compra ' || new.numero, new.id);
    end if;

  elsif new.estado = 'cancelado' and v_neto > 0 then
    update public.cuenta_puntos
       set puntos = puntos - v_neto, actualizado_en = now()
     where cliente_id = new.cliente_id;
    insert into public.movimientos_puntos(cliente_id, delta, motivo, pedido_id)
      values (new.cliente_id, -v_neto, 'Cancelación ' || new.numero, new.id);
  end if;

  return new;
end;
$$;
revoke all on function public.puntos_segun_estado_pedido() from public, anon, authenticated, service_role;

-- ════════════════════════════════════════════════════════════════════════════
-- E8 · La clienta elige su compensación (§9.6; A.4, A.5)
-- ════════════════════════════════════════════════════════════════════════════

-- Ata el código a compensación + opción + CLABE (§3.5; caso borde 18). D12 (mapa §3.2): en un
-- reembolso de un pedido cobrado por Mercado Pago la CLABE no cuenta, así que el código pedido
-- con una CLABE canjea con la misma, con otra o sin ella.
create or replace function public._contexto_eleccion(p_comp_id uuid, p_opcion text, p_clabe text)
returns bytea
language sql
stable
security definer
set search_path = ''
as $$
  select public._hash(p_comp_id::text || ':' || coalesce(p_opcion, '') || ':'
           || case when p_opcion = 'reembolso'
                        and (select public.reembolso_por(pe) from public.compensaciones c
                               join public.pedidos pe on pe.id = c.pedido_id
                              where c.id = p_comp_id) = 'mercadopago'
                   then '' else coalesce(p_clabe, '') end);
$$;
revoke all on function public._contexto_eleccion(uuid, text, text) from public, anon, authenticated, service_role;

-- §9.6 con A.4: el bono va solo sobre V (lo pagado por los renglones) y la bonificación se suma después.
create or replace function public._credito_de(p_comp_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select round(c.monto_de_pago + c.monto_de_saldo
               + least(coalesce((select sum(i.anticipo_monto) from public.pedido_items i
                                  where i.id = any (c.pedido_item_ids)), 0),
                       c.monto_de_pago + c.monto_de_saldo)
                 * coalesce(c.bono_pct, 0) / 100, 2)
         + c.monto_bonificacion
    from public.compensaciones c
   where c.id = p_comp_id;
$$;
revoke all on function public._credito_de(uuid) from public, anon, authenticated, service_role;

create or replace function public._validar_eleccion(p_comp_id uuid, p_opcion text, p_clabe text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when c.id is null then 'OPCION_NO_DISPONIBLE'
           when c.estado = 'esperando_eleccion' and not (coalesce(p_opcion, '') = any (c.opciones)) then 'OPCION_NO_DISPONIBLE'
           when c.estado = 'por_transferir' and not (p_opcion = 'credito' and 'credito' = any (c.opciones)) then 'OPCION_NO_DISPONIBLE'
           when c.estado not in ('esperando_eleccion', 'por_transferir') then 'OPCION_NO_DISPONIBLE'
           -- D12 (mapa §3.2): con todo cobrado por Mercado Pago no se pide CLABE, llegue o no.
           when p_opcion = 'reembolso'
                and (select public.reembolso_por(p) from public.pedidos p where p.id = c.pedido_id) <> 'mercadopago'
                and not coalesce(public._clabe_valida(p_clabe), false) then 'CLABE_INVALIDA'
         end
    from (select 1) as uno
    left join public.compensaciones c on c.id = p_comp_id;
$$;
revoke all on function public._validar_eleccion(uuid, text, text) from public, anon, authenticated, service_role;

create or replace function public._eleccion_ya_hecha(p_comp_id uuid, p_opcion text, p_clabe text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when c.opcion_elegida = p_opcion
                and c.estado in ('por_transferir', 'transferido', 'credito_emitido', 'credito_pendiente_cuenta', 'sin_efecto')
                and (p_opcion <> 'reembolso'
                     or c.medio_devolucion = 'mercadopago'  -- D12: la CLABE no cuenta
                     or exists (select 1 from public.compensacion_cuentas k
                                 where k.compensacion_id = c.id and k.clabe = p_clabe))
             then jsonb_build_object('ok', true, 'ya_elegida', true, 'estado', c.estado, 'compensacion_id', c.id)
         end
    from public.compensaciones c
   where c.id = p_comp_id;
$$;
revoke all on function public._eleccion_ya_hecha(uuid, text, text) from public, anon, authenticated, service_role;

-- Núcleo de la elección (§9.6). Quien llama ya bloqueó pagos → pedido → compensación y validó.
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
begin
  select * into c from public.compensaciones where id = p_comp_id for update;
  select cliente_id into v_cliente from public.pedidos where id = c.pedido_id;

  -- §9.7 / decisión 12 (verificación cruzada): elegir compensación por retraso cancela esos
  -- renglones como §9.5. Parcial: el núcleo de 3d (convierte la oferta viva, no crea otra).
  -- Total: _cancelar_pedido_interno (sin es_admin; _caida_total lo exigiría desde el servidor).
  if c.causa = 'retraso' and p_opcion <> 'esperar' then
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
      if c.sin_caducidad then
        perform set_config('saskesita.saldo_sin_caducidad', 'on', true);
      end if;
      insert into public.saldos_a_favor (cliente_id, monto, origen, estado, pedido_origen_id)
      values (v_cliente, c.monto_de_saldo, 'otro', 'disponible', c.pedido_id)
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
             estado = 'disponible'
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

-- [S] Manda el código de confirmación: «para enviar $X a la CLABE terminada en 1234».
create or replace function public.solicitar_codigo_confirmacion(
  p_numero text, p_token text, p_auth_uid uuid, p_compensacion_id uuid, p_opcion text, p_clabe text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acc record;
  c     public.compensaciones;
  v_err text;
begin
  perform public._solo_servidor();
  select * into v_acc from public._acceso_pedido(p_numero, p_token, p_auth_uid);
  if not found then
    return jsonb_build_object('enviar', false, 'error', 'SIN_ACCESO');
  end if;
  select * into c from public.compensaciones where id = p_compensacion_id and pedido_id = v_acc.pedido_id;
  if not found then
    return jsonb_build_object('enviar', false, 'error', 'OPCION_NO_DISPONIBLE');
  end if;
  -- La invitada que ya tiene cuenta pide aquí el código para reclamar su saldo a favor.
  if not (c.estado = 'credito_pendiente_cuenta' and p_opcion = 'credito') then
    v_err := public._validar_eleccion(c.id, p_opcion, p_clabe);
    if v_err is not null then
      return jsonb_build_object('enviar', false, 'error', v_err);
    end if;
  end if;

  return public._emitir_codigo_pedido(c.pedido_id, 'confirmar_compensacion',
           public._contexto_eleccion(c.id, p_opcion, p_clabe))
      || jsonb_build_object(
           'monto', case when p_opcion in ('reembolso', 'efectivo', 'abonar_saldo')
                           then c.monto_de_pago + case when p_opcion = 'abonar_saldo' then 0 else c.monto_bonificacion end
                         when c.estado = 'credito_pendiente_cuenta'
                           then coalesce(c.monto_credito, public._credito_de(c.id))
                         else public._credito_de(c.id) end,
           'clabe_ultimos4', case when p_opcion = 'reembolso'
                                       and (select public.reembolso_por(p) from public.pedidos p where p.id = c.pedido_id) <> 'mercadopago'
                                  then right(p_clabe, 4) end);
end;
$$;
revoke all on function public.solicitar_codigo_confirmacion(text, text, uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.solicitar_codigo_confirmacion(text, text, uuid, uuid, text, text) to service_role;

-- [S] La clienta elige. El reembolso pide siempre el código atado a la CLABE; lo demás, solo por
-- enlace; «esperar» nunca (§9.6).
create or replace function public.elegir_compensacion(
  p_numero text, p_token text, p_auth_uid uuid, p_compensacion_id uuid, p_opcion text,
  p_codigo text, p_clabe text, p_titular text, p_banco text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acc  record;
  v      public.pedidos;
  c      public.compensaciones;
  v_prev jsonb;
  v_err  text;
begin
  perform public._solo_servidor();
  select * into v_acc from public._acceso_pedido(p_numero, p_token, p_auth_uid);
  if not found then
    return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
  end if;

  v := public._bloquear_pedido(v_acc.pedido_id);
  select * into c from public.compensaciones where id = p_compensacion_id and pedido_id = v.id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
  end if;
  v_prev := public._eleccion_ya_hecha(c.id, p_opcion, p_clabe);
  if v_prev is not null then
    return v_prev;
  end if;
  v_err := public._validar_eleccion(c.id, p_opcion, p_clabe);
  -- El titular acompaña a la CLABE; por Mercado Pago (D12) no hay CLABE ni titular.
  if v_err is null and p_opcion = 'reembolso' and public.reembolso_por(v) <> 'mercadopago'
     and char_length(btrim(coalesce(p_titular, ''))) < 3 then
    v_err := 'CLABE_INVALIDA';
  end if;
  if v_err is not null then
    return jsonb_build_object('ok', false, 'error', v_err);
  end if;

  if p_opcion <> 'esperar' then
    if p_opcion = 'reembolso' or not v_acc.por_sesion then
      if public._canjear_codigo_pedido(v.id, 'confirmar_compensacion', p_codigo,
                                       public._contexto_eleccion(c.id, p_opcion, p_clabe)) is null then
        return jsonb_build_object('ok', false, 'error', 'CODIGO_INVALIDO');
      end if;
    end if;
  end if;

  return public._aplicar_eleccion(c.id, p_opcion, p_clabe, p_titular, p_banco,
           case when v_acc.por_sesion then 'clienta_cuenta' else 'clienta_enlace' end, now());
end;
$$;
revoke all on function public.elegir_compensacion(text, text, uuid, uuid, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.elegir_compensacion(text, text, uuid, uuid, text, text, text, text, text)
  to service_role;

-- ════════════════════════════════════════════════════════════════════════════
-- E9 · Reclamar el saldo a favor pendiente de cuenta (§9.6, caso borde 21)
-- ════════════════════════════════════════════════════════════════════════════
create or replace function public.reclamar_credito_pendiente(p_auth_uid uuid, p_compensacion_id uuid, p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cliente uuid;
  v_pid     uuid;
  c         public.compensaciones;
  v_saldo   uuid;
  v_monto   numeric;
begin
  perform public._solo_servidor();
  select id into v_cliente from public.clientes where auth_user_id = p_auth_uid;
  if p_auth_uid is null or v_cliente is null then
    return jsonb_build_object('ok', false, 'error', 'SIN_ACCESO');
  end if;
  select pedido_id into v_pid from public.compensaciones where id = p_compensacion_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
  end if;

  perform public._bloquear_pedido(v_pid);
  select * into c from public.compensaciones where id = p_compensacion_id for update;
  if c.estado = 'credito_emitido'
     and exists (select 1 from public.saldos_a_favor s where s.id = c.saldo_id and s.cliente_id = v_cliente) then
    return jsonb_build_object('ok', true, 'ya_reclamado', true, 'saldo_id', c.saldo_id);
  end if;
  if c.estado <> 'credito_pendiente_cuenta' then
    return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
  end if;
  -- {ok:false}, no raise: así el intento fallido se guarda (el 5.º invalida el código).
  if public._canjear_codigo_pedido(v_pid, 'confirmar_compensacion', p_codigo,
                                   public._contexto_eleccion(c.id, 'credito', null)) is null then
    return jsonb_build_object('ok', false, 'error', 'CODIGO_INVALIDO');
  end if;

  v_monto := coalesce(c.monto_credito, public._credito_de(c.id));
  if c.sin_caducidad then
    perform set_config('saskesita.saldo_sin_caducidad', 'on', true);
  end if;
  -- El origen sigue a la causa, igual que en _emitir_credito.
  insert into public.saldos_a_favor (cliente_id, monto, origen, estado, pedido_origen_id)
  values (v_cliente, v_monto,
          (case when c.causa = 'no_liquidado' then 'anticipo_no_liquidado' else 'otro' end)::public.origen_saldo,
          'disponible', v_pid)
  returning id into v_saldo;
  perform set_config('saskesita.saldo_sin_caducidad', 'off', true);

  update public.compensaciones
     set saldo_id = v_saldo, monto_credito = v_monto, estado = 'credito_emitido', actualizado_en = now()
   where id = c.id and estado = 'credito_pendiente_cuenta';
  perform public._encolar_aviso(v_pid, 'credito_emitido', 'clienta',
    jsonb_build_object('compensacion_id', c.id),
    'credito_emitido:' || c.id || ':' || floor(extract(epoch from now()))::bigint, now() + interval '7 days');

  return jsonb_build_object('ok', true, 'saldo_id', v_saldo, 'monto', v_monto);
end;
$$;
revoke all on function public.reclamar_credito_pendiente(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.reclamar_credito_pendiente(uuid, uuid, text) to service_role;

-- ════════════════════════════════════════════════════════════════════════════
-- E10 · Panel de compensaciones (§3.6; A.5 COH-13 y COH-21)
-- ════════════════════════════════════════════════════════════════════════════

-- [P] Lo que la clienta eligió por WhatsApp, con constancia (LFPC 92: el saldo a favor solo si ella lo elige).
create or replace function public.registrar_eleccion_compensacion(
  p_id uuid, p_opcion text, p_clabe text, p_titular text, p_banco text, p_telefono_coincide boolean, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pid  uuid;
  c      public.compensaciones;
  v_prev jsonb;
  v_err  text;
  v_r    jsonb;
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if not coalesce(p_telefono_coincide, false) then
    return jsonb_build_object('ok', false, 'error', 'TELEFONO_NO_COINCIDE');
  end if;
  if char_length(btrim(coalesce(p_nota, ''))) < 5 then
    return jsonb_build_object('ok', false, 'error', 'CONSTANCIA_REQUERIDA');
  end if;
  select pedido_id into v_pid from public.compensaciones where id = p_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
  end if;

  perform public._bloquear_pedido(v_pid);
  select * into c from public.compensaciones where id = p_id for update;
  v_prev := public._eleccion_ya_hecha(c.id, p_opcion, p_clabe);
  if v_prev is not null then
    return v_prev;
  end if;
  v_err := public._validar_eleccion(c.id, p_opcion, p_clabe);
  -- El titular acompaña a la CLABE; por Mercado Pago (D12) no hay CLABE ni titular, llegue o no.
  if v_err is null and p_opcion = 'reembolso'
     and (select public.reembolso_por(pe) from public.pedidos pe where pe.id = v_pid) <> 'mercadopago'
     and char_length(btrim(coalesce(p_titular, ''))) < 3 then
    v_err := 'CLABE_INVALIDA';
  end if;
  if v_err is not null then
    return jsonb_build_object('ok', false, 'error', v_err);
  end if;

  -- §3.6: por WhatsApp, el reembolso espera 24 h antes de poder transferirse.
  v_r := public._aplicar_eleccion(c.id, p_opcion, p_clabe, p_titular, p_banco, 'tienda_whatsapp',
           case when p_opcion = 'reembolso' then now() + interval '24 hours' else now() end);
  -- La constancia solo se guarda si la elección se aplicó (un {ok:false} del núcleo no deja rastro).
  if coalesce((v_r ->> 'ok')::boolean, false) then
    update public.compensaciones
       set constancia = jsonb_build_object('medio', 'whatsapp', 'fecha', now(), 'telefono_coincide', true,
                                           'nota', btrim(p_nota), 'registrado_por', auth.uid())
     where id = c.id;
  end if;
  return v_r;
end;
$$;
revoke all on function public.registrar_eleccion_compensacion(uuid, text, text, text, text, boolean, text)
  from public, anon, authenticated;
grant execute on function public.registrar_eleccion_compensacion(uuid, text, text, text, text, boolean, text)
  to authenticated;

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

-- [P] El reembolso rebotó (caso borde 32): vuelve a esperar elección y se borra la CLABE.
create or replace function public.reabrir_compensacion(p_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pid uuid;
  c     public.compensaciones;
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then
    return jsonb_build_object('ok', false, 'error', 'MOTIVO_INVALIDO');
  end if;
  select pedido_id into v_pid from public.compensaciones where id = p_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
  end if;

  perform public._bloquear_pedido(v_pid);
  select * into c from public.compensaciones where id = p_id for update;
  if c.estado = 'esperando_eleccion' and c.devuelta_en is not null then
    return jsonb_build_object('ok', true, 'ya_reabierta', true);
  end if;
  if c.estado not in ('por_transferir', 'transferido') then
    return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
  end if;

  delete from public.compensacion_cuentas where compensacion_id = c.id;
  -- El historial de la transferencia que rebotó queda en la bitácora.
  update public.compensaciones
     set estado = 'esperando_eleccion',
         devuelta_en = now(),
         motivo_devolucion = btrim(p_motivo),
         opcion_elegida = null, medio_devolucion = null, monto_transferir = null,
         elegido_en = null, elegido_por = null, constancia = null, disponible_desde = null, transferir_antes_de = null,
         transferido_en = null, transferido_por = null, referencia = null,
         ruta_comprobante_transferencia = null, entregado_efectivo_en = null, punto_entrega = null,
         actualizado_en = now()
   where id = c.id and estado = c.estado;
  perform public._encolar_aviso(c.pedido_id, 'reembolso_devuelto', 'clienta',
    jsonb_build_object('compensacion_id', c.id),
    'reembolso_devuelto:' || c.id || ':' || floor(extract(epoch from now()))::bigint, now() + interval '7 days');
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.reabrir_compensacion(uuid, text) from public, anon, authenticated;
grant execute on function public.reabrir_compensacion(uuid, text) to authenticated;

-- [P] Cancelar una compensación abierta, con nota (§1.5).
create or replace function public.cancelar_compensacion(p_id uuid, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pid uuid;
  c     public.compensaciones;
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if char_length(btrim(coalesce(p_nota, ''))) < 5 then
    return jsonb_build_object('ok', false, 'error', 'CONSTANCIA_REQUERIDA');
  end if;
  select pedido_id into v_pid from public.compensaciones where id = p_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
  end if;

  perform public._bloquear_pedido(v_pid);
  select * into c from public.compensaciones where id = p_id for update;
  if c.estado = 'cancelada' then
    return jsonb_build_object('ok', true, 'ya_cancelada', true);
  end if;
  if c.estado not in ('propuesta', 'esperando_eleccion', 'por_transferir', 'credito_pendiente_cuenta') then
    return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
  end if;

  delete from public.compensacion_cuentas where compensacion_id = c.id;
  delete from public.compensacion_renglones where compensacion_id = c.id;
  -- Si ya había vuelto la parte pagada con saldo, ese saldo sigue siendo de la clienta: al soltar
  -- saldo_id cuenta como Sr en la bolsa y no se vuelve a devolver.
  update public.compensaciones
     set estado = 'cancelada', saldo_id = null,
         nota = concat_ws(' · ', nota, btrim(p_nota)),
         actualizado_en = now()
   where id = c.id and estado = c.estado;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.cancelar_compensacion(uuid, text) from public, anon, authenticated;
grant execute on function public.cancelar_compensacion(uuid, text) to authenticated;

-- ════════════════════════════════════════════════════════════════════════════
-- E11 · Bonificación (A.4) y compensación manual de reclamaciones (A.2)
-- ════════════════════════════════════════════════════════════════════════════

-- [P] Bonificación adicional que la clienta reclama (LFPC 92); va fuera de la bolsa.
create or replace function public.registrar_bonificacion(p_compensacion_id uuid, p_monto numeric, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pid   uuid;
  c       public.compensaciones;
  v_monto numeric := round(p_monto, 2);
begin
  if not public.es_personal('{administradora}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if v_monto is null or v_monto <= 0 then
    return jsonb_build_object('ok', false, 'error', 'MONTO_INSUFICIENTE');
  end if;
  if char_length(btrim(coalesce(p_nota, ''))) < 5 then
    return jsonb_build_object('ok', false, 'error', 'CONSTANCIA_REQUERIDA');
  end if;
  select pedido_id into v_pid from public.compensaciones where id = p_compensacion_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
  end if;

  perform public._bloquear_pedido(v_pid);
  select * into c from public.compensaciones where id = p_compensacion_id for update;
  if c.estado not in ('esperando_eleccion', 'por_transferir', 'transferido', 'credito_pendiente_cuenta') then
    return jsonb_build_object('ok', false, 'error', 'OPCION_NO_DISPONIBLE');
  end if;

  update public.compensaciones
     set monto_bonificacion = monto_bonificacion + v_monto,
         monto_transferir = case when estado in ('por_transferir', 'transferido')
                                 then monto_transferir + v_monto else monto_transferir end,
         monto_credito = case when estado = 'credito_pendiente_cuenta' and monto_credito is not null
                              then monto_credito + v_monto else monto_credito end,
         nota = concat_ws(' · ', nota,
                  case when estado = 'transferido'
                       then format('Bonificación de $%s transferida aparte: %s', v_monto, btrim(p_nota))
                       else format('Bonificación de $%s: %s', v_monto, btrim(p_nota)) end),
         actualizado_en = now()
   where id = c.id;
  return jsonb_build_object('ok', true,
    'monto_bonificacion', (select monto_bonificacion from public.compensaciones where id = c.id));
end;
$$;
revoke all on function public.registrar_bonificacion(uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.registrar_bonificacion(uuid, numeric, text) to authenticated;

-- [P] Compensación que registra la dueña: reclamaciones defecto/paqueteria (A.2) y cancelaciones
-- con pago de legado («Registrar compensación», §8.2). Tope Bp; trg_compensaciones_tope lo repite.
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
  if p_opciones is null or cardinality(p_opciones) = 0
     or not (p_opciones <@ public._opciones_devolucion(v.id)) then
    raise exception 'OPCION_NO_DISPONIBLE';
  end if;
  if p_devolucion_id is not null then
    select * into d from public.devoluciones where id = p_devolucion_id and pedido_id = v.id for update;
    if not found or d.tipo = 'revocacion' or d.estado in ('compensada', 'rechazada') then
      raise exception 'OPCION_NO_DISPONIBLE';
    end if;
  end if;

  select * into b from public._bolsa(v.id);
  if v_monto > b.bp then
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

-- ════════════════════════════════════════════════════════════════════════════
-- E12 · Lo que mi_pedido muestra de compensaciones y de «Cancelar mi compra»
-- (redefinen los stubs de 3c; deben seguir STABLE y sin escrituras)
-- ════════════════════════════════════════════════════════════════════════════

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
           'reembolso_por', (select public.reembolso_por(p) from public.pedidos p where p.id = c.pedido_id))
           order by c.creado_en, c.id), '[]'::jsonb)
    from public.compensaciones c
   where c.pedido_id = p_pedido_id
     and c.estado not in ('propuesta', 'cancelada', 'sin_efecto');
$$;
revoke all on function public._mi_pedido_compensaciones(uuid, boolean) from public, anon, authenticated, service_role;

-- Las mismas reglas que cancelar_por_clienta (Tarea 3) y solicitar_devolucion (Tarea 6), sin escribir.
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
begin
  select * into v from public.pedidos where id = p_pedido_id;
  select * into d
    from public.devoluciones
   where pedido_id = p_pedido_id and tipo = 'revocacion'
   order by solicitada_en desc
   limit 1;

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
    'devolucion', case when d.id is not null then jsonb_build_object(
      'id', d.id,
      'estado', d.estado,
      'devolver_hasta', public._devolver_hasta(v.entregado_en),
      'enviar_antes_de', case when d.estado = 'solicitada' and d.enviado_en is null
                              then public._mas_dias_habiles(d.avisado_en,
                                     coalesce(public._plazo('devolucion_envio_dias_habiles'), 10)::int)
                         end)
    end);
end;
$$;
revoke all on function public._mi_pedido_cancelacion(uuid) from public, anon, authenticated, service_role;

-- <<< 0036 §E





-- >>> 0036 §F avisos y procesos (3f)
-- ── F1. Trigger 7: un aviso a la clienta por cada cambio de estado (§2.1, §7) ──
create or replace function public._aviso_por_cambio()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tipo  text;
  v_clave text;
  v_epoch bigint := extract(epoch from now())::bigint;
begin
  -- Reversa de la pena (3d): `_revertir_pena_preventa` ya leyó la regla de `vencida:<pedido>` y
  -- reabre el pedido en preventa_anticipo (con la bandera de abajo). Se archiva ese aviso para
  -- que un segundo vencimiento encole el suyo, con su regla y sus compensaciones, en vez de
  -- chocar con la clave vieja (`_encolar_aviso` devuelve el id viejo). Va antes del return.
  if new.estado = 'preventa_anticipo' and old.estado is distinct from 'preventa_anticipo' then
    update public.avisos
       set clave_idem = clave_idem || ':rev' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint
     where clave_idem = 'vencida:' || new.id;
  end if;

  -- Las RPC con aviso propio lo suprimen (§3.1).
  if coalesce(current_setting('saskesita.aviso_especifico', true), '') = 'on' then
    return null;
  end if;

  if new.estado is distinct from old.estado then
    -- Mercado Pago: el webhook conserva su correo (§7). Un saldo aprobado por
    -- transferencia (D1) sí avisa.
    if new.estado in ('pagado', 'preventa_anticipo')
       and exists (select 1 from public.pagos pg
                    where pg.pedido_id = new.id and pg.tipo = 'mercadopago' and pg.estado = 'aprobado')
       and not exists (select 1 from public.pagos pg
                        where pg.pedido_id = new.id and pg.concepto = 'saldo' and pg.estado = 'aprobado') then
      return null;
    end if;

    v_tipo := case
      when old.estado = 'cancelado' and new.estado in ('pagado', 'preventa_anticipo')
        then 'pedido_reactivado'
      -- Un rechazo del saldo (T10) también vuelve a preventa_anticipo: lo avisa rechazar_revision.
      when new.estado = 'preventa_anticipo' and old.estado in ('pendiente_pago', 'por_validar')
           and not exists (select 1 from public.pagos pg
                            where pg.pedido_id = new.id and pg.concepto = 'saldo' and pg.estado = 'pendiente')
        then 'apartado'
      -- preventa_anticipo → pagado directo: la pena revertida de 3d (_revertir_pena_preventa
      -- reabre en preventa_anticipo con la bandera y luego aprueba el saldo sin ella).
      -- Solo si alguien pagó el saldo: el de $0 de D7 («ya estaba lista», al cancelar renglones)
      -- pasa a pagado sin pago y lo explica el correo de la cancelación o de la oferta.
      when new.estado = 'pagado' and old.estado in ('por_validar', 'preventa_anticipo')
           and exists (select 1 from public.pagos pg
                        where pg.pedido_id = new.id and pg.concepto = 'saldo' and pg.estado = 'aprobado'
                          and pg.monto > 0)
        then 'preventa_liquidada'
      when new.estado = 'pagado' and old.estado = 'pendiente_pago' and new.metodo_pago = 'contra_entrega'
        then 'pago_recibido_contra_entrega'
      when new.estado = 'pagado' and old.estado in ('pendiente_pago', 'por_validar')
        then 'pago_verificado'
      when new.estado = 'en_preparacion' then 'preparando'
      -- Compatibilidad (en_reparto → enviado con el formulario viejo): solo si cambió la guía.
      when new.estado = 'enviado' and old.estado = 'en_reparto'
        then case when new.guia_tracking is distinct from old.guia_tracking
                       and new.guia_tracking is not null then 'guia_actualizada' end
      when new.estado = 'enviado' then 'enviado'
      when new.estado = 'en_reparto' then 'en_camino'
      when new.estado = 'entregado' then 'entregado'
      when new.estado = 'cancelado' then 'cancelado'
    end;
    v_clave := 'estado:' || new.id || ':' || new.estado || ':' || v_epoch;
  elsif new.guia_tracking is distinct from old.guia_tracking
        and new.guia_tracking is not null
        and new.estado in ('enviado', 'en_reparto') then
    v_tipo  := 'guia_actualizada';
    v_clave := 'estado:' || new.id || ':guia:' || v_epoch;
  end if;

  if v_tipo is not null then
    perform public._encolar_aviso(new.id, v_tipo, 'clienta', '{}'::jsonb, v_clave,
                                  now() + interval '48 hours');
  end if;
  return null;
end;
$$;
-- [C]: también fuera de service_role (Supabase se lo da por omisión; regla de 3a).
revoke all on function public._aviso_por_cambio() from public, anon, authenticated, service_role;

drop trigger if exists trg_pedidos_avisos on public.pedidos;
create trigger trg_pedidos_avisos
  after update of estado, guia_tracking on public.pedidos
  for each row execute function public._aviso_por_cambio();

-- ── F2. Bandeja de avisos: premisa, render congelado, tomar y marcar (§3.5, §7) ──

-- Regla que de verdad aplica a una preventa no liquidada (A.3, decisión 6): la del
-- pedido si aceptó términos con L2; si los términos no traen L2 (o es legado), la
-- clave preventa_no_liquidada_legado. La usan los correos para elegir la variante.
create or replace function public._regla_no_liquidada_efectiva(p_pedido_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when coalesce(tv.incluye_pena_l2, false) then
      case when pe.regla_no_liquidada = 'retener' and pe.acepto_pena_preventa_en is not null
           then 'retener' else 'saldo_a_favor' end
    else coalesce(public._config('preventa_no_liquidada_legado') #>> '{}', 'saldo_a_favor')
  end
  from public.pedidos pe
  left join public.terminos_versiones tv on tv.version = pe.version_terminos
  where pe.id = p_pedido_id;
$$;
revoke all on function public._regla_no_liquidada_efectiva(uuid) from public, anon, authenticated, service_role;

-- ¿Sigue siendo verdad lo que el aviso va a decir? (§7 «Premisa al enviar»)
create or replace function public._premisa_aviso(p_aviso public.avisos)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_estado public.estado_pedido;
  v_pg     public.pagos;
  v_hoy    date := (now() at time zone 'America/Mexico_City')::date;
begin
  if p_aviso.pedido_id is not null then
    select pe.estado into v_estado from public.pedidos pe where pe.id = p_aviso.pedido_id;
    if v_estado is null then return false; end if;
    if p_aviso.tipo = 'cancelado' and v_estado <> 'cancelado' then return false; end if;
    -- Pedido cancelado: no salen los avisos que no son de cancelación.
    if v_estado = 'cancelado' and p_aviso.tipo = any (array[
         'pedido_recibido','tienda_pedido_nuevo','recordatorio_pago','comprobante_recibido',
         'tienda_comprobante','plazo_extendido','apartado','pago_verificado','preventa_liquidada',
         'pago_recibido_contra_entrega','pedido_reactivado','preparando','enviado','guia_actualizada',
         'en_camino','entregado','entregado_contra_entrega','preventa_llego','preventa_llego_pagada',
         'recordatorio_liquidar','gracia_liquidar','envio_extra_pendiente','existencia_enviada',
         'mixto_atrasado','preventa_vencida_envio']) then
      return false;
    end if;
    -- Reversa de la pena (n.º 23): el pedido volvió a preventa_anticipo antes de que saliera el
    -- aviso de vencimiento; decirle «venció» a quien ya la recuperó sería falso.
    if p_aviso.tipo in ('preventa_vencida', 'preventa_vencida_envio') and v_estado = 'preventa_anticipo' then
      return false;
    end if;
  end if;

  -- registrar_acceso_aviso (3c) valida el hash solo en el primer registro: si el enlace propio de
  -- este aviso ya se revocó (rotación o corrección de correo), el reintento llevaría un enlace muerto.
  if exists (select 1 from public.pedido_accesos pa
              where pa.aviso_id = p_aviso.id and pa.revocado_en is not null) then
    return false;
  end if;

  if p_aviso.tipo in ('recordatorio_pago', 'recordatorio_liquidar', 'gracia_liquidar') then
    select * into v_pg from public.pagos where id = (p_aviso.datos->>'pago_id')::uuid;
    if v_pg.id is null or v_pg.estado <> 'pendiente' or v_pg.cerrado_en is not null
       or v_pg.vence_en is null
       or exists (select 1 from public.comprobantes c
                   where c.pago_id = v_pg.id and c.estado_revision = 'en_revision') then
      return false;
    end if;
    if p_aviso.tipo = 'gracia_liquidar' then
      return now() < v_pg.vence_en + make_interval(days => public._plazo('gracia_liquidar_dias')::int);
    end if;
    -- El recordatorio es del plazo con el que se encoló (rec:<pago>:<epoch>).
    return v_pg.vence_en > now()
       and extract(epoch from v_pg.vence_en)::bigint::text = split_part(p_aviso.clave_idem, ':', 3);
  elsif p_aviso.tipo = 'mixto_atrasado' then
    return exists (select 1 from public.pedidos pe
                    where pe.id = p_aviso.pedido_id and pe.estado = 'preventa_anticipo'
                      and pe.existencia_lista_envio_en is null and pe.existencia_enviada_en is null);
  elsif p_aviso.tipo in ('compensacion_ofrecida', 'compensacion_recordatorio') then
    return exists (select 1 from public.compensaciones c
                    where c.id = (p_aviso.datos->>'compensacion_id')::uuid
                      and c.estado = 'esperando_eleccion')
       -- Lo de existencia ya enviado + revocación: la oferta del envío que no se prestó nace en la
       -- misma transacción que cancelaste_tu_compra y ese correo ya lleva las dos compensaciones.
       and not (p_aviso.tipo = 'compensacion_ofrecida'
                and exists (select 1 from public.compensaciones c
                             where c.id = (p_aviso.datos->>'compensacion_id')::uuid
                               and c.causa = 'envio_no_prestado')
                and exists (select 1 from public.avisos o
                             where o.pedido_id = p_aviso.pedido_id and o.tipo = 'cancelaste_tu_compra'
                               and o.creado_en = p_aviso.creado_en and o.descartado_en is null));
  elsif p_aviso.tipo = 'preventa_llego' then
    -- «Ya le avisé» (3d) encola llego:<pago>:wa<epoch> aunque llego:<pago> siga en cola: sale un
    -- solo «¡Llegó!». El recorrido llego:<pago>:r<n> pasa cuando el anterior rebotó o se descartó.
    return not exists (select 1 from public.avisos o
                        where o.tipo = 'preventa_llego' and o.id < p_aviso.id
                          and o.datos->>'pago_id' = p_aviso.datos->>'pago_id'
                          and o.descartado_en is null and o.rebotado_en is null);
  elsif p_aviso.tipo = 'saldo_por_vencer' then
    return exists (select 1 from public.saldos_a_favor s
                    where s.id = (p_aviso.datos->>'saldo_id')::uuid
                      and s.monto > 0 and s.estado = 'disponible' and s.expira_en >= v_hoy);
  end if;
  return true;
end;
$$;
revoke all on function public._premisa_aviso(public.avisos) from public, anon, authenticated, service_role;

-- Datos del correo, leídos UNA vez (primer intento) y congelados en avisos.render:
-- así cada reintento lleva el mismo cuerpo. Sin dirección de la clienta ni token.
create or replace function public._render_aviso(p_aviso public.avisos)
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
  if p_aviso.tipo = 'cancelaste_tu_compra' then
    v_comp_ids := coalesce(v_comp_ids, '{}') || coalesce((
      select array_agg(c.id) from public.compensaciones c
       where c.pedido_id = p_aviso.pedido_id and c.causa = 'envio_no_prestado'
         and c.creado_en = p_aviso.creado_en), '{}'::uuid[]);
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
               and exists (select 1 from public.pedido_items i where i.pedido_id = v_pe.id and not i.es_preventa))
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
         'saldo_expira_en', (select s.expira_en from public.saldos_a_favor s where s.id = c.saldo_id))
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
    'tiempos_entrega', public._config('tiempos_entrega'));
end;
$$;
revoke all on function public._render_aviso(public.avisos) from public, anon, authenticated, service_role;

create or replace function public.tomar_avisos(p_limite int, p_pedido_id uuid default null)
returns setof public.avisos
language plpgsql
security definer
set search_path = ''
as $$
declare
  a      public.avisos;
  v_ids  bigint[];
begin
  perform public._solo_servidor();
  -- Pausa (§7): no se toma nada; la caducidad sigue corriendo.
  if coalesce((public._config('avisos')->>'pausado')::boolean, false) then return; end if;

  -- SKIP LOCKED: dos trabajadores a la vez (after() + pg_net) no se esperan ni se
  -- bloquean en cruz; lo que otro tiene tomado lo descarta él o la siguiente toma.
  update public.avisos set descartado_en = now(), ultimo_error = 'caducado'
   where id in (select id from public.avisos
                 where enviado_en is null and descartado_en is null and caduca_en <= now()
                 for update skip locked);

  -- Más de 10 pedidos nuevos en una hora: un solo correo a la tienda con la lista (§3.8).
  -- shortcut: agrupa todos los pendientes de una vez; si llegan muchos más, se agrupan en la siguiente toma.
  if (select count(*) from public.avisos
       where tipo = 'tienda_pedido_nuevo' and enviado_en > now() - interval '1 hour') >= 10 then
    select array_agg(id order by id) into v_ids from (
      select id from public.avisos
       where tipo = 'tienda_pedido_nuevo' and enviado_en is null and descartado_en is null
         and render is null and enviar_desde <= now()
         and (tomado_en is null or tomado_en < now() - interval '10 minutes')
       order by id
       for update skip locked) s;
    if coalesce(cardinality(v_ids), 0) > 1 then
      update public.avisos
         set datos = datos || jsonb_build_object('agrupados',
               (select jsonb_agg(pe.numero order by av.id)
                  from public.avisos av join public.pedidos pe on pe.id = av.pedido_id
                 where av.id = any (v_ids)))
       where id = v_ids[1];
      update public.avisos set descartado_en = now(), ultimo_error = 'agrupado:' || v_ids[1]
       where id = any (v_ids[2:]);
    end if;
  end if;

  for a in
    select * from public.avisos
     where enviado_en is null and descartado_en is null and enviar_desde <= now()
       and (tomado_en is null or tomado_en < now() - interval '10 minutes')
       and (p_pedido_id is null or pedido_id = p_pedido_id)
     order by id
     limit least(greatest(coalesce(p_limite, 20), 1), 50)
     for update skip locked
  loop
    if not public._premisa_aviso(a) then
      update public.avisos set descartado_en = now(), ultimo_error = 'premisa' where id = a.id;
      update public.pedido_accesos set revocado_en = now()
       where aviso_id = a.id and revocado_en is null;
      continue;
    end if;
    update public.avisos
       set tomado_en = now(), intentos = intentos + 1,
           render = coalesce(render, public._render_aviso(a))
     where id = a.id
     returning * into a;
    return next a;
  end loop;
end;
$$;
revoke all on function public.tomar_avisos(int, uuid) from public, anon, authenticated;
grant execute on function public.tomar_avisos(int, uuid) to service_role;

create or replace function public.marcar_aviso(p_id bigint, p_resultado text, p_error text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.avisos;
begin
  perform public._solo_servidor();
  if p_resultado is null or p_resultado not in ('ok', 'error', 'descartar') then
    raise exception 'RESULTADO_INVALIDO';
  end if;
  select * into a from public.avisos where id = p_id for update;
  if not found or a.enviado_en is not null or a.descartado_en is not null then return; end if;

  if p_resultado = 'ok' then
    update public.avisos set enviado_en = now(), ultimo_error = null where id = p_id;
    -- El plazo para liquidar arranca con el correo «¡Llegó!» (§6, §7): la fecha que dice el
    -- correo, salvo que el envío llegara tarde (reintentos); entonces la de hoy + 7 días,
    -- para no darle menos de lo que promete la cláusula 6.5.
    if a.tipo = 'preventa_llego' and a.datos ? 'pago_id' then
      update public.pagos
         set vence_en = greatest((a.render->'pago'->>'vence_en')::timestamptz,
                                 public._fin_de_dia(now() + make_interval(days => public._plazo('liquidar_dias')::int)))
       where id = (a.datos->>'pago_id')::uuid and vence_en is null and estado = 'pendiente';
    end if;
  elsif p_resultado = 'error' and a.intentos < 8 then
    update public.avisos
       set ultimo_error = left(coalesce(p_error, 'error'), 300), tomado_en = null,
           enviar_desde = now() + interval '5 minutes' * power(2, a.intentos)
     where id = p_id;
  else
    update public.avisos
       set descartado_en = now(), ultimo_error = left(coalesce(p_error, p_resultado), 300)
     where id = p_id;
    update public.pedido_accesos set revocado_en = now()
     where aviso_id = p_id and revocado_en is null;
  end if;
end;
$$;
revoke all on function public.marcar_aviso(bigint, text, text) from public, anon, authenticated;
grant execute on function public.marcar_aviso(bigint, text, text) to service_role;

-- ── F3. programar_recordatorios() (§3.7; A.1.1, A.3, A.5) ──
create or replace function public.programar_recordatorios()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r             record;
  v_n           int := 0;
  v_id          bigint;
  v_hoy         date := (now() at time zone 'America/Mexico_City')::date;
  v_h_pago      int := public._plazo('recordatorio_horas_antes')::int;
  v_h_liq       int := public._plazo('recordatorio_liquidar_horas_antes')::int;
  v_gracia      int := public._plazo('gracia_liquidar_dias')::int;
  v_oferta      int := public._plazo('retraso_oferta_dias_habiles')::int;
  v_paga_ella   boolean := coalesce((public._config('plazos')->>'envio_extra_lo_paga_clienta')::boolean, true);
begin
  if not coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) then
    return 0;
  end if;

  -- 1) Pago inicial (24 h antes) y saldo de preventa (48 h antes). Se vuelve a recordar
  --    si el plazo cambió después del último recordatorio (la clave lleva el plazo).
  for r in
    select pg.id, pg.pedido_id, pg.vence_en, pg.concepto
      from public.pagos pg
      join public.pedidos pe on pe.id = pg.pedido_id
     where pg.estado = 'pendiente' and pg.tipo = 'transferencia_manual' and pg.monto > 0
       and pg.cerrado_en is null and pg.vence_en > now()
       and ((pg.concepto in ('completo', 'anticipo') and pe.estado = 'pendiente_pago'
             and pg.vence_en <= now() + make_interval(hours => v_h_pago)
             and (pg.recordatorio_en is null or pg.recordatorio_en < pg.vence_en - make_interval(hours => v_h_pago)))
         or (pg.concepto = 'saldo' and pe.estado = 'preventa_anticipo'
             and pg.vence_en <= now() + make_interval(hours => v_h_liq)
             and (pg.recordatorio_en is null or pg.recordatorio_en < pg.vence_en - make_interval(hours => v_h_liq))))
       and not exists (select 1 from public.comprobantes c
                        where c.pago_id = pg.id and c.estado_revision = 'en_revision')
     for update of pg skip locked
  loop
    begin
      update public.pagos set recordatorio_en = now() where id = r.id;
      v_id := public._encolar_aviso(r.pedido_id,
                case when r.concepto = 'saldo' then 'recordatorio_liquidar' else 'recordatorio_pago' end,
                'clienta', jsonb_build_object('pago_id', r.id),
                'rec:' || r.id || ':' || extract(epoch from r.vence_en)::bigint, r.vence_en);
      if v_id is not null then v_n := v_n + 1; end if;
    exception when others then
      insert into public.procesos_incidencias (proceso, pedido_id, error, creado_en)
      values ('programar_recordatorios', r.pedido_id, sqlerrm, now());
    end;
  end loop;

  -- 2) Inicio de la gracia del saldo (A.3).
  for r in
    select pg.id, pg.pedido_id, pg.vence_en
      from public.pagos pg
      join public.pedidos pe on pe.id = pg.pedido_id
     where pg.concepto = 'saldo' and pg.estado = 'pendiente' and pg.monto > 0 and pg.cerrado_en is null
       and pe.estado = 'preventa_anticipo'
       and pg.vence_en <= now() and now() < pg.vence_en + make_interval(days => v_gracia)
       and not exists (select 1 from public.comprobantes c
                        where c.pago_id = pg.id and c.estado_revision = 'en_revision')
       and not exists (select 1 from public.avisos a where a.clave_idem = 'gracia:' || pg.id)
  loop
    begin
      v_id := public._encolar_aviso(r.pedido_id, 'gracia_liquidar', 'clienta',
                jsonb_build_object('pago_id', r.id), 'gracia:' || r.id,
                r.vence_en + make_interval(days => v_gracia));
      if v_id is not null then v_n := v_n + 1; end if;
    exception when others then
      insert into public.procesos_incidencias (proceso, pedido_id, error, creado_en)
      values ('programar_recordatorios', r.pedido_id, sqlerrm, now());
    end;
  end loop;

  -- 3) Recordatorio de elección a los 7 y a los 21 días del ofrecimiento. Solo las
  --    claves que aún no existen (no recorre cada hora las ya avisadas).
  for r in
    select x.id, x.pedido_id, x.clave
      from (select c.id, c.pedido_id, d.desde,
                   'comp_rec:' || c.id || ':'
                     || case when d.desde <= now() - interval '21 days' then '21' else '7' end as clave
              from public.compensaciones c
              cross join lateral (
                select coalesce((select min(a.creado_en) from public.avisos a
                                  where a.clave_idem = 'comp_of:' || c.id), c.creado_en) as desde) d
             where c.estado = 'esperando_eleccion') x
     where x.desde <= now() - interval '7 days'
       and not exists (select 1 from public.avisos a where a.clave_idem = x.clave)
  loop
    begin
      v_id := public._encolar_aviso(r.pedido_id, 'compensacion_recordatorio', 'clienta',
                jsonb_build_object('compensacion_id', r.id), r.clave,
                now() + interval '7 days');
      if v_id is not null then v_n := v_n + 1; end if;
    exception when others then
      insert into public.procesos_incidencias (proceso, pedido_id, error, creado_en)
      values ('programar_recordatorios', r.pedido_id, sqlerrm, now());
    end;
  end loop;

  -- 4) Propuestas por retraso que salen solas a los 3 días hábiles (A.5, COH-15). Es
  --    un plazo de la tienda: cuenta solo los días inhábiles fijos.
  for r in
    select c.id, c.pedido_id
      from public.compensaciones c
     where c.estado = 'propuesta' and c.propuesta_en is not null
       and public._mas_dias_habiles(c.propuesta_en, v_oferta, true) < now()
  loop
    begin
      perform 1 from public.pedidos where id = r.pedido_id for update skip locked;
      continue when not found;
      update public.compensaciones set estado = 'esperando_eleccion', actualizado_en = now()
       where id = r.id and estado = 'propuesta';
      if found then
        v_id := public._encolar_aviso(r.pedido_id, 'compensacion_ofrecida', 'clienta',
                  jsonb_build_object('compensacion_id', r.id), 'comp_of:' || r.id,
                  now() + interval '7 days');
        if v_id is not null then v_n := v_n + 1; end if;
      end if;
    exception when others then
      insert into public.procesos_incidencias (proceso, pedido_id, error, creado_en)
      values ('programar_recordatorios', r.pedido_id, sqlerrm, now());
    end;
  end loop;

  -- 5) Mixto con la preventa atrasada (A.1.1, decisión 7): se pregunta una sola vez.
  for r in
    select pe.id, pe.paqueteria,
           (select coalesce(sum(i.cantidad), 0)::int from public.pedido_items i
             where i.pedido_id = pe.id and not i.es_preventa and i.cancelado_en is null) as piezas
      from public.pedidos pe
     where pe.estado = 'preventa_anticipo'
       and pe.existencia_lista_envio_en is null and pe.existencia_enviada_en is null
       and exists (select 1 from public.pedido_items i
                    where i.pedido_id = pe.id and not i.es_preventa and i.cancelado_en is null)
       and exists (select 1 from public.pedido_items i
                    where i.pedido_id = pe.id and i.es_preventa and i.cancelado_en is null
                      and i.llegada_registrada_en is null and i.llegada_prometida < v_hoy)
       and not exists (select 1 from public.avisos a where a.clave_idem = 'mixto:' || pe.id)
  loop
    begin
      v_id := public._encolar_aviso(r.id, 'mixto_atrasado', 'clienta',
                jsonb_build_object('costo_envio_extra',
                  case when not v_paga_ella or r.paqueteria is null then 0
                       else public._tarifa_envio(r.paqueteria, r.piezas) end),
                'mixto:' || r.id, now() + interval '7 days');
      if v_id is not null then v_n := v_n + 1; end if;
    exception when others then
      insert into public.procesos_incidencias (proceso, pedido_id, error, creado_en)
      values ('programar_recordatorios', r.id, sqlerrm, now());
    end;
  end loop;

  -- 6) Saldo a favor que vence en 30 días o menos (A.5, decisión 5).
  for r in
    select s.id, s.monto, s.expira_en, s.pedido_origen_id
      from public.saldos_a_favor s
     where s.expira_en is not null and s.monto > 0 and s.estado = 'disponible'
       and s.expira_en between v_hoy and v_hoy + 30
       and not exists (select 1 from public.avisos a where a.clave_idem = 'saldo_vence:' || s.id)
  loop
    begin
      v_id := public._encolar_aviso(r.pedido_origen_id, 'saldo_por_vencer', 'clienta',
                jsonb_build_object('saldo_id', r.id, 'monto', r.monto, 'expira_en', r.expira_en),
                'saldo_vence:' || r.id,
                (r.expira_en + 1)::timestamp at time zone 'America/Mexico_City');
      if v_id is not null then v_n := v_n + 1; end if;
    exception when others then
      insert into public.procesos_incidencias (proceso, pedido_id, error, creado_en)
      values ('programar_recordatorios', r.pedido_origen_id, sqlerrm, now());
    end;
  end loop;

  return v_n;
end;
$$;
revoke all on function public.programar_recordatorios() from public, anon, authenticated;
-- /api/cron/liberar-reservas la llama con service role (respaldo diario de Vercel, §3.8).
grant execute on function public.programar_recordatorios() to service_role;

-- ── F4. Procesos diarios: cuota, resumen a la tienda, mantenimiento y disparo (§3.7) ──

-- Las mismas ventanas que autorizar_subida_comprobante (3c): subidas en la de
-- consumir_rate_limit('subidas:global', …, 86400) (día UTC) y bytes desde las 00:00 del Centro.
create or replace function public._cuota_subidas()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with v as (select to_timestamp(floor(extract(epoch from now()) / 86400) * 86400) as inicio,
                    date_trunc('day', now() at time zone 'America/Mexico_City')
                      at time zone 'America/Mexico_City' as inicio_centro),
       s as (select coalesce((select max(r.conteo) from public.rate_limits r, v
                               where r.clave = 'subidas:global' and r.ventana_inicio = v.inicio), 0) as n,
                    public._plazo('cuota_subidas_dia') as tope),
       b as (select coalesce((select sum(c.tamano_bytes) from public.comprobantes c, v
                               where c.subido_en >= v.inicio_centro), 0) as bytes,
                    public._plazo('cuota_mb_dia') as tope)
  select jsonb_build_object(
           'subidas', s.n, 'tope_subidas', s.tope,
           'mb', round(b.bytes / 1048576.0, 1), 'tope_mb', b.tope,
           'al_70', s.n >= 0.7 * s.tope or b.bytes >= 0.7 * b.tope * 1048576)
    from s, b;
$$;
revoke all on function public._cuota_subidas() from public, anon, authenticated, service_role;

create or replace function public.resumen_diario_tienda()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hoy     date := (now() at time zone 'America/Mexico_City')::date;
  v_fin_hoy timestamptz := (v_hoy + 1)::timestamp at time zone 'America/Mexico_City';
  v_gracia  int := public._plazo('gracia_liquidar_dias')::int;
  v_oferta  int := public._plazo('retraso_oferta_dias_habiles')::int;
  v_dev     int := public._plazo('devolucion_envio_dias_habiles')::int;
  v_cuota   jsonb := public._cuota_subidas();
  v_secc    jsonb;
  v_id      bigint;
begin
  -- Ya salió hoy. Va antes de armar nada: _encolar_aviso devuelve el id existente
  -- cuando la clave choca, así que no sirve para saber si encoló.
  if exists (select 1 from public.avisos a where a.clave_idem = 'resumen:' || v_hoy) then
    return 0;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('clave', s.clave, 'titulo', s.titulo,
                                               'elementos', to_jsonb(s.elementos)) order by s.orden), '[]'::jsonb)
    into v_secc
    from (
      select 1 as orden, 'revisiones_24h' as clave, 'Comprobantes en revisión hace más de 24 h' as titulo,
             array(select distinct pe.numero
                     from public.comprobantes c
                     join public.pagos pg on pg.id = c.pago_id
                     join public.pedidos pe on pe.id = pg.pedido_id
                    where c.estado_revision = 'en_revision' and c.subido_en < now() - interval '24 hours'
                    order by pe.numero) as elementos
      union all
      select 2, 'vencen_hoy', 'Pagos por transferencia que vencen hoy',
             array(select pe.numero from public.pagos pg join public.pedidos pe on pe.id = pg.pedido_id
                    where pg.estado = 'pendiente' and pg.tipo = 'transferencia_manual' and pg.cerrado_en is null
                      and pg.vence_en between now() and v_fin_hoy
                      and pe.estado in ('pendiente_pago', 'preventa_anticipo')
                    order by pg.vence_en)
      union all
      select 3, 'contra_entrega_24h', 'Contra entregas cuyo apartado vence en las próximas 24 h',
             array(select pe.numero from public.pagos pg join public.pedidos pe on pe.id = pg.pedido_id
                    where pe.metodo_pago = 'contra_entrega' and pe.estado = 'pendiente_pago'
                      and pg.estado = 'pendiente' and pg.vence_en < now() + interval '24 hours'
                    order by pg.vence_en)
      union all
      select 4, 'en_gracia', 'Saldos de preventa en sus días de gracia',
             array(select pe.numero from public.pagos pg join public.pedidos pe on pe.id = pg.pedido_id
                    where pg.concepto = 'saldo' and pg.estado = 'pendiente' and pg.cerrado_en is null
                      and pe.estado = 'preventa_anticipo'
                      and pg.vence_en < now() and now() < pg.vence_en + make_interval(days => v_gracia)
                    order by pg.vence_en)
      union all
      select 5, 'esperando_aviso', 'Saldos de preventa esperando el aviso «¡Llegó!»',
             array(select pe.numero from public.pagos pg join public.pedidos pe on pe.id = pg.pedido_id
                    where pg.concepto = 'saldo' and pg.estado = 'pendiente' and pg.cerrado_en is null
                      and pg.vence_en is null and pe.estado = 'preventa_anticipo'
                    order by pe.numero)
      union all
      select 6, 'propuestas_retraso', 'Ofertas por retraso sin confirmar',
             array(select pe.numero from public.compensaciones c join public.pedidos pe on pe.id = c.pedido_id
                    where c.estado = 'propuesta' order by c.propuesta_en)
      union all
      select 7, 'propuestas_manana', 'Ofertas por retraso que saldrán solas mañana',
             array(select pe.numero from public.compensaciones c join public.pedidos pe on pe.id = c.pedido_id
                    where c.estado = 'propuesta' and c.propuesta_en is not null
                      and public._mas_dias_habiles(c.propuesta_en, v_oferta, true) < now() + interval '1 day'
                    order by c.propuesta_en)
      union all
      select 8, 'reembolsos_3_dias', 'Reembolsos por transferir con 3 días hábiles o más',
             array(select pe.numero from public.compensaciones c join public.pedidos pe on pe.id = c.pedido_id
                    where c.estado = 'por_transferir'
                      and public.dias_habiles_entre(greatest(c.elegido_en, coalesce(c.disponible_desde, c.elegido_en)),
                                                    now(), true) >= 3
                    order by c.transferir_antes_de nulls last)
      union all
      select 9, 'eleccion_7_dias', 'Compensaciones esperando la elección de la clienta hace más de 7 días',
             array(select pe.numero from public.compensaciones c join public.pedidos pe on pe.id = c.pedido_id
                    where c.estado = 'esperando_eleccion' and c.creado_en < now() - interval '7 days'
                    order by c.creado_en)
      union all
      select 10, 'sin_entregar_20', 'Pedidos enviados hace más de 20 días hábiles sin marcar «Entregado»',
             array(select pe.numero from public.pedidos pe
                    where pe.estado in ('enviado', 'en_reparto') and pe.entregado_en is null
                      and public.dias_habiles_entre(
                            coalesce((select max(a.creado_en) from public.auditoria_pedidos a
                                       where a.tabla = 'pedidos' and a.registro_id = pe.id
                                         and a.datos_despues->>'estado' = 'enviado'
                                         and a.datos_antes->>'estado' is distinct from 'enviado'), pe.creado_en),
                            now()) > 20
                    order by pe.numero)
      union all
      select 11, 'devoluciones_sin_guia', 'Devoluciones sin envío de la pieza después de 10 días hábiles',
             array(select pe.numero from public.devoluciones d join public.pedidos pe on pe.id = d.pedido_id
                    where d.estado = 'solicitada' and d.enviado_en is null and d.recibida_en is null
                      and public.dias_habiles_entre(d.avisado_en, now()) > v_dev
                    order by d.avisado_en)
      union all
      select 12, 'reclamaciones_10_dias', 'Reclamaciones con 10 días o más (el plazo legal es de 15)',
             array(select pe.numero from public.compensaciones c join public.pedidos pe on pe.id = c.pedido_id
                    where c.causa in ('defecto', 'paqueteria')
                      and c.estado in ('propuesta', 'esperando_eleccion', 'por_transferir')
                      and c.reclamado_en < now() - interval '10 days'
                   union
                   select pe.numero from public.devoluciones d join public.pedidos pe on pe.id = d.pedido_id
                    where d.tipo <> 'revocacion' and d.estado = 'solicitada'
                      and d.solicitada_en < now() - interval '10 days')
      union all
      select 13, 'avisos_fallidos', 'Correos con fallas en las últimas 24 h',
             array(select '#' || a.id || ' ' || a.tipo from public.avisos a
                    where a.creado_en > now() - interval '24 hours'
                      and ((a.enviado_en is null and a.descartado_en is null and a.ultimo_error is not null)
                        or (a.descartado_en is not null
                            and a.ultimo_error not in ('inactivo', 'premisa', 'caducado')
                            and a.ultimo_error not like 'agrupado:%'))
                    order by a.id)
      union all
      select 14, 'corridas_fallidas', 'Procesos automáticos que fallaron en 24 h',
             array(select j.jobname || ' · ' || to_char(d.start_time at time zone 'America/Mexico_City', 'DD/MM HH24:MI')
                     from cron.job_run_details d join cron.job j on j.jobid = d.jobid
                    where d.status = 'failed' and d.start_time > now() - interval '24 hours'
                    order by d.start_time)
      union all
      select 15, 'incidencias', 'Incidencias de los procesos en 24 h',
             -- AVISO_NO_ENTREGADO no es un fallo: se recorrió el plazo del saldo porque faltó un correo.
             array(select case when i.error like 'AVISO_NO_ENTREGADO:%'
                               then 'Correo de preventa no entregado a tiempo (se recorrió el plazo): '
                                    || coalesce(pe.numero, 'sin pedido')
                               else i.proceso || ': ' || left(coalesce(i.error, ''), 120) end
                     from public.procesos_incidencias i
                     left join public.pedidos pe on pe.id = i.pedido_id
                    where i.creado_en > now() - interval '24 hours' order by i.creado_en)
      union all
      select 16, 'cuota_subidas', 'Cuota diaria de subidas de comprobantes al 70 %',
             case when (v_cuota->>'al_70')::boolean
                  then array['Subidas: ' || (v_cuota->>'subidas') || ' de ' || (v_cuota->>'tope_subidas')
                             || ' · MB: ' || (v_cuota->>'mb') || ' de ' || (v_cuota->>'tope_mb')]
                  else array[]::text[] end
    ) s
   where cardinality(s.elementos) > 0;

  if jsonb_array_length(v_secc) = 0 then return 0; end if;
  v_id := public._encolar_aviso(null, 'tienda_resumen', 'tienda',
            jsonb_build_object('fecha', v_hoy, 'secciones', v_secc),
            'resumen:' || v_hoy, now() + interval '12 hours');
  return case when v_id is null then 0 else 1 end;
end;
$$;
revoke all on function public.resumen_diario_tienda() from public, anon, authenticated, service_role;

create or replace function public.mantenimiento_diario()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_codigos int; v_accesos int; v_avisos int; v_disparos int; v_clabes int; v_cron int;
begin
  delete from public.codigos_acceso where creado_en < now() - interval '30 days';
  get diagnostics v_codigos = row_count;

  -- Los accesos con comprobantes que los citan se quedan (fk de comprobantes.acceso_id).
  delete from public.pedido_accesos a
   where a.expira_en < now() - interval '180 days'
     and not exists (select 1 from public.comprobantes c where c.acceso_id = a.id);
  get diagnostics v_accesos = row_count;

  delete from public.avisos av
   where (av.enviado_en < now() - interval '180 days' or av.descartado_en < now() - interval '180 days')
     and not exists (select 1 from public.pedido_accesos a where a.aviso_id = av.id);
  get diagnostics v_avisos = row_count;

  delete from public.avisos_disparos where creado_en < now() - interval '7 days';
  get diagnostics v_disparos = row_count;

  -- CLABE: 60 días después de transferir, salvo que se haya reabierto (ya no estaría en 'transferido').
  update public.compensacion_cuentas cc set clabe = null, purgada_en = now()
    from public.compensaciones c
   where c.id = cc.compensacion_id and cc.purgada_en is null
     and c.estado = 'transferido' and c.transferido_en < now() - interval '60 days';
  get diagnostics v_clabes = row_count;

  -- pg_cron no limpia su historial y la base Free es de 500 MB.
  delete from cron.job_run_details where end_time < now() - interval '14 days';
  get diagnostics v_cron = row_count;

  -- shortcut: comprobantes y comprobantes de reembolso no se purgan; se agrega cuando el abogado
  -- y el contador fijen la conservación (§3.7, p. ej. 10 años por el art. 49 del Código de Comercio).
  return jsonb_build_object('codigos', v_codigos, 'accesos', v_accesos, 'avisos', v_avisos,
           'disparos', v_disparos, 'clabes', v_clabes, 'cron_detalles', v_cron,
           'tamano_cron_detalles', pg_size_pretty(pg_total_relation_size('cron.job_run_details')));
end;
$$;
revoke all on function public.mantenimiento_diario() from public, anon, authenticated, service_role;

create or replace function public.disparar_avisos()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url     text;
  v_secreto text;
  v_id      bigint;
begin
  if coalesce((public._config('avisos')->>'pausado')::boolean, false) then return null; end if;
  if not exists (select 1 from public.avisos
                  where enviado_en is null and descartado_en is null
                    and enviar_desde <= now() and caduca_en > now()
                    and (tomado_en is null or tomado_en < now() - interval '10 minutes')) then
    return null;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'saskesita_url_avisos';
  select decrypted_secret into v_secreto from vault.decrypted_secrets where name = 'saskesita_cron_secret';
  if v_url is null or v_secreto is null then
    insert into public.procesos_incidencias (proceso, error, creado_en)
    values ('disparar_avisos', 'FALTAN_SECRETOS_VAULT', now());
    return null;
  end if;
  -- La ruta corta a los 45 s; pg_net espera hasta 55 s antes de marcar timed_out.
  v_id := net.http_post(
            url := v_url,
            body := '{}'::jsonb,
            params := '{}'::jsonb,
            headers := jsonb_build_object('Authorization', 'Bearer ' || v_secreto,
                                          'Content-Type', 'application/json'),
            timeout_milliseconds := 55000);
  insert into public.avisos_disparos (request_id, creado_en) values (v_id, now());
  return v_id;
end;
$$;
revoke all on function public.disparar_avisos() from public, anon, authenticated, service_role;

-- ── F5. Panel: salud de los procesos, banner, prueba de correo y rebote (§3.6, §8) ──
create or replace function public.salud_procesos()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_worker boolean;
begin
  if not public.es_personal('{administradora}'::public.rol_admin[]) then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  begin
    perform net.check_worker_is_up();
    v_worker := true;
  exception when others then
    v_worker := false;
  end;
  return jsonb_build_object(
    'activo',  coalesce((public._config('pedido_confiable')->>'activo')::boolean, false),
    'pausado', coalesce((public._config('avisos')->>'pausado')::boolean, false),
    'jobs', (select coalesce(jsonb_agg(jsonb_build_object(
               'jobname', j.jobname, 'schedule', j.schedule, 'active', j.active,
               'ultima', (select jsonb_build_object('status', d.status, 'inicio', d.start_time,
                                                    'fin', d.end_time, 'mensaje', left(d.return_message, 200))
                            from cron.job_run_details d where d.jobid = j.jobid
                           order by d.start_time desc limit 1)) order by j.jobid), '[]'::jsonb)
               from cron.job j where j.jobname like '%-saskesita'),
    'avisos', (select jsonb_build_object(
                 'ultimo_enviado_en', max(a.enviado_en),
                 'pendiente_mas_viejo_en', min(a.enviar_desde) filter (where a.enviado_en is null and a.descartado_en is null),
                 'pendientes', count(*) filter (where a.enviado_en is null and a.descartado_en is null),
                 'fallidos_24h', count(*) filter (where a.enviado_en is null and a.descartado_en is null
                                                   and a.ultimo_error is not null and a.creado_en > now() - interval '24 hours'),
                 'descartados_24h', count(*) filter (where a.descartado_en > now() - interval '24 hours'
                                                      and a.ultimo_error is distinct from 'inactivo'))
                 from public.avisos a),
    'pg_net', jsonb_build_object('worker_arriba', v_worker,
                                 'cola', (select count(*) from net.http_request_queue)),
    'disparos', (select coalesce(jsonb_agg(jsonb_build_object(
                   'request_id', ad.request_id, 'creado_en', ad.creado_en, 'status_code', r.status_code,
                   'error', left(r.error_msg, 200), 'timed_out', r.timed_out) order by ad.creado_en desc), '[]'::jsonb)
                   from (select * from public.avisos_disparos order by creado_en desc limit 20) ad
                   left join net._http_response r on r.id = ad.request_id),
    'incidencias', (select coalesce(jsonb_agg(jsonb_build_object(
                      'proceso', i.proceso, 'pedido_id', i.pedido_id, 'error', left(i.error, 300),
                      'creado_en', i.creado_en) order by i.creado_en desc), '[]'::jsonb)
                      from (select * from public.procesos_incidencias order by creado_en desc limit 20) i));
end;
$$;
revoke all on function public.salud_procesos() from public, anon, authenticated;
grant execute on function public.salud_procesos() to authenticated;

create or replace function public.alertas_panel()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v       jsonb := '[]'::jsonb;
  v_viejo timestamptz;
  v_ultimo timestamptz;
  v_hay_pendientes boolean;
begin
  if not public.es_personal('{administradora,auxiliar}'::public.rol_admin[]) then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  select min(enviar_desde) into v_viejo from public.avisos
   where enviado_en is null and descartado_en is null and enviar_desde <= now() and caduca_en > now();
  select max(enviado_en) into v_ultimo from public.avisos;
  -- Con el proveedor caído marcar_aviso deja los fallidos en espera (enviar_desde futuro, 5 min · 2^intentos):
  -- no están «vencidos», pero siguen pendientes y sin_envios debe verlos.
  select exists (select 1 from public.avisos
                  where enviado_en is null and descartado_en is null and caduca_en > now()
                    and (enviar_desde <= now() or ultimo_error is not null)) into v_hay_pendientes;

  if v_viejo < now() - interval '30 minutes' then
    v := v || jsonb_build_array(jsonb_build_object('clave', 'avisos_atrasados', 'nivel', 'rojo',
           'texto', 'Hay correos sin enviar desde hace más de 30 minutos.'));
  end if;
  -- Solo con correos pendientes: una tienda tranquila puede pasar 2 h sin mandar nada.
  if v_hay_pendientes and (v_ultimo is null or v_ultimo < now() - interval '2 hours') then
    v := v || jsonb_build_array(jsonb_build_object('clave', 'sin_envios', 'nivel', 'rojo',
           'texto', 'No ha salido ningún correo en 2 horas y hay correos pendientes.'));
  end if;
  if exists (select 1 from public.comprobantes c
               join public.pagos pg on pg.id = c.pago_id
               join public.pedidos pe on pe.id = pg.pedido_id
              where c.estado_revision = 'en_revision' and pe.estado <> 'cancelado'
                and c.subido_en < now() - interval '24 hours') then
    v := v || jsonb_build_array(jsonb_build_object('clave', 'revisiones_24h', 'nivel', 'rojo',
           'texto', 'Hay comprobantes esperando revisión desde hace más de 24 horas.'));
  end if;
  if exists (select 1 from cron.job_run_details d join cron.job j on j.jobid = d.jobid
              where j.jobname like '%-saskesita' and d.status = 'failed'
                and d.start_time > now() - interval '24 hours') then
    v := v || jsonb_build_array(jsonb_build_object('clave', 'corrida_fallida', 'nivel', 'rojo',
           'texto', 'Falló un proceso automático en las últimas 24 horas.'));
  end if;
  if (public._cuota_subidas()->>'al_70')::boolean then
    v := v || jsonb_build_array(jsonb_build_object('clave', 'cuota_subidas', 'nivel', 'rojo',
           'texto', 'Las subidas de comprobantes de hoy pasan del 70 % de la cuota diaria.'));
  end if;
  return jsonb_build_object('alertas', v,
                            'por_revisar', (select count(*) from public.v_revisiones_por_revisar));
end;
$$;
revoke all on function public.alertas_panel() from public, anon, authenticated;
grant execute on function public.alertas_panel() to authenticated;

create or replace function public.enviar_aviso_prueba(p_programado boolean)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Milisegundos: dos pruebas en el mismo segundo no chocan en clave_idem.
  v_ms bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  if not public.es_personal('{administradora}'::public.rol_admin[]) then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  -- La programada espera 1 minuto: la manda el job de 5 minutos (pg_net), no after().
  return public._encolar_aviso(null, 'prueba', 'tienda',
           jsonb_build_object('programado', coalesce(p_programado, false)),
           'prueba:' || v_ms, now() + interval '1 hour',
           case when p_programado then now() + interval '1 minute' else now() end);
end;
$$;
revoke all on function public.enviar_aviso_prueba(boolean) from public, anon, authenticated;
grant execute on function public.enviar_aviso_prueba(boolean) to authenticated;

create or replace function public.marcar_aviso_rebotado(p_aviso_id bigint, p_nota text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.es_personal('{administradora,auxiliar}'::public.rol_admin[]) then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  if char_length(btrim(coalesce(p_nota, ''))) not between 5 and 500 then
    raise exception 'MOTIVO_INVALIDO';
  end if;
  -- Lo usa la pena de A.3: un aviso rebotado no cuenta como entregado.
  update public.avisos
     set rebotado_en = coalesce(rebotado_en, now()),
         ultimo_error = left('rebote: ' || btrim(p_nota), 300)
   where id = p_aviso_id and para = 'clienta' and enviado_en is not null;
  if not found then
    raise exception 'AVISO_NO_ENVIADO';
  end if;
end;
$$;
revoke all on function public.marcar_aviso_rebotado(bigint, text) from public, anon, authenticated;
grant execute on function public.marcar_aviso_rebotado(bigint, text) to authenticated;

-- ── F6. Jobs nuevos de pg_cron (§6). Sin tragar excepciones: si pg_cron falla, 0036 aborta.
--    cron.schedule con un nombre existente lo actualiza (re-ejecutable). Los jobid 1 y 2 no se tocan.
--    avisos-saskesita vive en supabase/snippets/0036_programar_avisos.sql (exige Vault).
select cron.schedule('recordatorios-saskesita', '15 * * * *',
                     'select public.programar_recordatorios();');
select cron.schedule('resumen-retrasos-saskesita', '0 14 * * *',
                     $cmd$do $$ begin perform public.detectar_preventas_retrasadas(); perform public.resumen_diario_tienda(); end $$;$cmd$);
select cron.schedule('mantenimiento-saskesita', '30 10 * * *',
                     'select public.mantenimiento_diario();');

-- <<< 0036 §F





-- >>> 0036 §G panel de cobro (3i)

-- ── G1 · rechazar_revision: el cargo de envío extra huérfano (3d n.º 21) ───────────
-- Misma firma y mismos permisos que en §B; esta definición va después y gana.
create or replace function public.rechazar_revision(
  p_pago_id uuid,
  p_comprobante_ids uuid[],
  p_motivo text,
  p_tipo text default 'otro',
  p_faltante numeric default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago      record;
  v_estado    public.estado_pedido;
  v_lista     timestamptz;
  v_ronda     uuid[];
  v_num       smallint;
  v_motivo    text := btrim(coalesce(p_motivo, ''));
  v_faltante  numeric := case when p_tipo = 'monto_incompleto' then round(p_faltante, 2) end;
  v_vence     timestamptz;
  v_restantes int;
begin
  if not public.es_personal('{administradora,auxiliar}') then raise exception 'ROL_INSUFICIENTE'; end if;
  if char_length(v_motivo) not between 5 and 500
     or p_tipo is null or p_tipo not in ('otro', 'monto_incompleto')
     or (p_tipo = 'monto_incompleto' and coalesce(p_faltante, 0) <= 0) then
    raise exception 'MOTIVO_INVALIDO';
  end if;

  -- Locks (§3.1): pago → pedido → comprobantes.
  select id, pedido_id, tipo, concepto, estado, vence_en into v_pago
    from public.pagos where id = p_pago_id for update;
  if not found then raise exception 'PAGO_INEXISTENTE'; end if;
  if v_pago.tipo <> 'transferencia_manual' then raise exception 'METODO_NO_VALIDABLE_MANUALMENTE'; end if;
  select estado, preventa_lista_en into v_estado, v_lista from public.pedidos where id = v_pago.pedido_id for update;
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

  select max(ronda) into v_num from public.comprobantes where id = any(v_ronda);
  update public.comprobantes
     set estado_revision = 'rechazado', motivo_rechazo = v_motivo, tipo_rechazo = p_tipo,
         faltante = v_faltante, revisado_por = auth.uid(), revisado_en = now()
   where id = any(v_ronda);

  -- 3i · Un cargo de envío extra que ya no se puede pagar se cierra en vez de pedir otro
  -- comprobante: la preventa ya llegó (el saldo toma su lugar; MIXTO_NO_ATRASADO) o el pedido
  -- salió de preventa_anticipo. Sin plazo nuevo, sin aviso «comprobante_rechazado» y sin tocar
  -- el estado del pedido; deja libre uq_pagos_envio_extra_pendiente.
  if v_pago.concepto = 'envio_extra' and (v_lista is not null or v_estado <> 'preventa_anticipo') then
    update public.pagos set cerrado_en = now(), cerrado_motivo = 'sistema' where id = p_pago_id;
    return jsonb_build_object('ok', true, 'vence_en', null, 'cerrado', true);
  end if;

  v_vence := v_pago.vence_en;
  if v_estado <> 'cancelado' then
    -- Plazo nuevo de al menos 48 h (§6); el recordatorio se rearma solo si
    -- queda ventana para él más 12 h.
    v_vence := greatest(coalesce(v_pago.vence_en, now()),
                        now() + make_interval(hours => public._plazo('reintento_horas')::int));
    update public.pagos
       set vence_en = v_vence,
           recordatorio_en = case
             when v_vence - now() > make_interval(hours => public._plazo('recordatorio_horas_antes')::int + 12)
               then null else recordatorio_en end
     where id = p_pago_id;
    if v_estado = 'por_validar' then
      perform set_config('saskesita.aviso_especifico', 'on', true);
      update public.pedidos
         set estado = case when v_pago.concepto = 'saldo' then 'preventa_anticipo'::public.estado_pedido
                           else 'pendiente_pago'::public.estado_pedido end
       where id = v_pago.pedido_id;
      perform set_config('saskesita.aviso_especifico', 'off', true);
    end if;
  end if;

  -- Tope de 3 rondas rechazadas; las de monto incompleto no cuentan (A.5).
  select greatest(0, public._plazo('max_rechazos')::int - count(distinct ronda)::int) into v_restantes
    from public.comprobantes
   where pago_id = p_pago_id and estado_revision = 'rechazado'
     and coalesce(tipo_rechazo, 'otro') <> 'monto_incompleto';

  perform public._encolar_aviso(v_pago.pedido_id, 'comprobante_rechazado', 'clienta',
    jsonb_strip_nulls(jsonb_build_object('pago_id', p_pago_id, 'motivo', v_motivo, 'vence_en', v_vence,
                                         'intentos_restantes', v_restantes, 'faltante', v_faltante)),
    'rech:' || p_pago_id || ':' || v_num, now() + interval '48 hours');

  return jsonb_build_object('ok', true, 'vence_en', v_vence, 'intentos_restantes', v_restantes);
end;
$$;
revoke all on function public.rechazar_revision(uuid, uuid[], text, text, numeric) from public, anon, authenticated;
grant execute on function public.rechazar_revision(uuid, uuid[], text, text, numeric) to authenticated;

-- ── G2 · cerrar_revision_sin_aviso: no bajar el pedido por un envío extra ────────────
-- Misma firma y permisos que en §B; esta definición va después y gana. Hermana de G1.
create or replace function public.cerrar_revision_sin_aviso(p_pago_id uuid, p_motivo text, p_nota text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago   record;
  v_estado public.estado_pedido;
  v_lista  timestamptz;
  v_ronda  uuid[];
  v_nota   text := btrim(coalesce(p_nota, ''));
begin
  if not public.es_personal('{administradora}') then raise exception 'ROL_INSUFICIENTE'; end if;
  if p_motivo is null
     or p_motivo not in ('no_corresponde', 'duplicado', 'sin_deposito_en_estado_de_cuenta')
     or char_length(v_nota) not between 5 and 500 then
    raise exception 'MOTIVO_INVALIDO';
  end if;

  select id, pedido_id, tipo, concepto, estado into v_pago
    from public.pagos where id = p_pago_id for update;
  if not found then raise exception 'PAGO_INEXISTENTE'; end if;
  if v_pago.tipo <> 'transferencia_manual' then raise exception 'METODO_NO_VALIDABLE_MANUALMENTE'; end if;
  select estado, preventa_lista_en into v_estado, v_lista from public.pedidos where id = v_pago.pedido_id for update;
  select coalesce(array_agg(c.id order by c.id), '{}') into v_ronda
    from (select id from public.comprobantes
           where pago_id = p_pago_id and estado_revision = 'en_revision'
           order by id for update) c;
  if cardinality(v_ronda) = 0 or v_pago.estado <> 'pendiente' then
    return jsonb_build_object('ok', false, 'ya_revisado', true);
  end if;

  -- La bitácora de comprobantes (3a) guarda quién y cuándo; el motivo queda en la fila.
  update public.comprobantes
     set estado_revision = 'archivado', motivo_rechazo = p_motivo || ' · ' || v_nota,
         revisado_por = auth.uid(), revisado_en = now()
   where id = any(v_ronda);

  -- I1: sin ronda abierta, el pedido deja de estar en por_validar. El cargo envio_extra nunca lo
  -- movió a por_validar (_comprobantes_despues_insertar), así que cerrarlo no lo devuelve: con la
  -- ronda del saldo aún en revisión, bajarlo a pendiente_pago dejaría el saldo sin aprobar.
  if v_estado = 'por_validar' and v_pago.concepto <> 'envio_extra' then
    perform set_config('saskesita.aviso_especifico', 'on', true);
    update public.pedidos
       set estado = case when v_pago.concepto = 'saldo' then 'preventa_anticipo'::public.estado_pedido
                         else 'pendiente_pago'::public.estado_pedido end
     where id = v_pago.pedido_id;
    perform set_config('saskesita.aviso_especifico', 'off', true);
  end if;

  -- Mismo criterio que G1: un cargo de envío extra que ya no se puede pagar se cierra; si no,
  -- queda pendiente y vivo en v_pagos_esperando (_cerrar_envio_extra ya corrió en la llegada).
  if v_pago.concepto = 'envio_extra' and (v_lista is not null or v_estado <> 'preventa_anticipo') then
    update public.pagos set cerrado_en = now(), cerrado_motivo = 'sistema' where id = p_pago_id;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.cerrar_revision_sin_aviso(uuid, text, text) from public, anon, authenticated;
grant execute on function public.cerrar_revision_sin_aviso(uuid, text, text) to authenticated;

-- <<< 0036 §G






-- >>> 0036 §R relleno, triggers de comprobantes e informe (3a)

-- ── R1 · relleno B1–B12 (Tarea 11) ──────────────────────────────────────────

-- Los triggers de comprobantes se crean DESPUÉS del relleno (R2), porque B3
-- reclasifica los de legado. En una segunda aplicación ya existen: se quitan
-- aquí y R2 los vuelve a crear.
drop trigger if exists trg_comprobantes_antes_insertar on public.comprobantes;
drop trigger if exists trg_comprobantes_despues_insertar on public.comprobantes;
drop trigger if exists trg_comprobantes_inmutables on public.comprobantes;

-- [C] Relleno de la expand (spec §2.1 «Relleno»; B12 de A.2). Idempotente.
-- p_pedidos = null: todos (producción). Las pruebas pasan sus pedidos.
create or replace function public._relleno_0036(p_pedidos uuid[] default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v        jsonb := '{}'::jsonb;
  n        int;
  r        record;
  v_prev   text := coalesce(current_setting('saskesita.aviso_especifico', true), '');
  v_faltan text[] := '{}';
  v_viejo  constant text := 'Venció el plazo (automático, sistema anterior)';
  v_tardio interval := make_interval(days => public._plazo('tardio_dias')::int);
  v_liq    interval := make_interval(days => public._plazo('liquidar_dias')::int);
begin
  perform set_config('saskesita.aviso_especifico', 'on', true);

  -- B11 · el saldo emitido antes de 0036: monto original = monto y nunca caduca (A.5, H1).
  update public.saldos_a_favor sf
     set monto_original = sf.monto, expira_en = null
   where sf.monto_original is null
     and (p_pedidos is null or sf.pedido_origen_id = any (p_pedidos));
  get diagnostics n = row_count;
  v := v || jsonb_build_object('b11_saldos', n);

  -- B12 · entregado_en (A.2): el paso a entregado en la bitácora; sin bitácora
  -- (antes de 0017), la fecha del pedido, para que su ventana de L1 no quede abierta.
  update public.pedidos pe
     set entregado_en = a.creado_en
    from (select distinct on (ap.registro_id) ap.registro_id, ap.creado_en
            from public.auditoria_pedidos ap
           where ap.tabla = 'pedidos' and ap.accion = 'UPDATE'
             and ap.datos_despues ->> 'estado' = 'entregado'
             and ap.datos_antes ->> 'estado' is distinct from 'entregado'
           order by ap.registro_id, ap.creado_en) a
   where a.registro_id = pe.id and pe.estado = 'entregado' and pe.entregado_en is null
     and (p_pedidos is null or pe.id = any (p_pedidos));
  get diagnostics n = row_count;
  v := v || jsonb_build_object('b12_entregado', n);
  update public.pedidos pe set entregado_en = pe.creado_en
   where pe.estado = 'entregado' and pe.entregado_en is null
     and (p_pedidos is null or pe.id = any (p_pedidos));
  get diagnostics n = row_count;
  v := v || jsonb_build_object('b12_sin_bitacora', n);

  -- B4 · origen de las cancelaciones, con la fila de bitácora del paso a cancelado.
  n := 0;
  for r in
    select pe.id, pe.cancelado_por, pe.motivo_cancelacion,
           a.id as fila, a.actor_auth_uid as actor, a.creado_en as en_bitacora,
           exists (select 1 from public.pagos g where g.pedido_id = pe.id and g.estado = 'aprobado') as con_aprobados
      from public.pedidos pe
      left join lateral (
        select ap.id, ap.actor_auth_uid, ap.creado_en
          from public.auditoria_pedidos ap
         where ap.tabla = 'pedidos' and ap.registro_id = pe.id and ap.accion = 'UPDATE'
           and ap.datos_despues ->> 'estado' = 'cancelado'
           and ap.datos_antes ->> 'estado' is distinct from 'cancelado'
         order by ap.creado_en desc
         limit 1) a on true
     where pe.estado = 'cancelado' and pe.cancelado_origen is null
       and (p_pedidos is null or pe.id = any (p_pedidos))
  loop
    if r.cancelado_por is not null or r.actor is not null then
      update public.pedidos set cancelado_origen = 'panel' where id = r.id;
    elsif r.motivo_cancelacion in ('Venció el plazo de 48 h para subir el comprobante',
                                   'Venció el apartado de 72 h de contra entrega') then
      update public.pedidos set cancelado_origen = 'plazo', cancelado_en = coalesce(cancelado_en, r.en_bitacora)
       where id = r.id;
    elsif r.motivo_cancelacion = 'Reembolso/contracargo de Mercado Pago' then
      update public.pedidos set cancelado_origen = 'sistema' where id = r.id;
    elsif r.fila is null then
      update public.pedidos set cancelado_origen = 'sistema_anterior' where id = r.id;
    elsif r.motivo_cancelacion is null then
      update public.pedidos
         set cancelado_origen = case when r.con_aprobados then 'preventa_vencida' else 'plazo' end,
             motivo_cancelacion = v_viejo,
             cancelado_en = r.en_bitacora
       where id = r.id;
    else
      update public.pedidos set cancelado_origen = 'sistema' where id = r.id;
    end if;
    n := n + 1;
  end loop;
  v := v || jsonb_build_object('b4_cancelados', n);

  -- B3 · comprobantes de legado (origen 'legado' sin UPDATE, por el default de A2).
  with c as (
    select co.id,
           case
             when g.estado = 'aprobado' then 'aceptado'
             when g.estado = 'rechazado' then 'rechazado'
             when g.estado = 'pendiente' and g.tipo = 'transferencia_manual'
                  and pe.estado in ('pendiente_pago','por_validar','preventa_anticipo')
               then case when row_number() over (partition by co.pago_id order by co.subido_en desc, co.id desc) <= 3
                         then 'en_revision' else 'sustituido' end
             when g.estado = 'pendiente' and g.tipo = 'transferencia_manual' and pe.estado = 'cancelado'
                  and pe.cancelado_origen = 'plazo' and pe.cancelado_en >= now() - v_tardio
               then case when row_number() over (partition by co.pago_id order by co.subido_en desc, co.id desc) = 1
                         then 'en_revision' else 'archivado' end
             else 'archivado'
           end as destino
      from public.comprobantes co
      join public.pagos g on g.id = co.pago_id
      join public.pedidos pe on pe.id = g.pedido_id
     where co.origen = 'legado' and co.estado_revision = 'en_revision'
       and (p_pedidos is null or pe.id = any (p_pedidos))
  )
  update public.comprobantes co
     set estado_revision = c.destino,
         motivo_rechazo = case when c.destino = 'rechazado' then '(sin motivo: sistema anterior)' end
    from c
   where c.id = co.id and c.destino <> 'en_revision';
  get diagnostics n = row_count;
  v := v || jsonb_build_object('b3_comprobantes', n);

  -- B2 · el estado sigue a la ronda (I1).
  update public.pedidos pe set estado = 'pendiente_pago'
   where pe.estado = 'por_validar'
     and (p_pedidos is null or pe.id = any (p_pedidos))
     and not exists (select 1 from public.pagos g where g.pedido_id = pe.id and g.estado = 'aprobado')
     and not exists (select 1 from public.pagos g
                      where g.pedido_id = pe.id and g.estado = 'pendiente' and g.concepto = 'saldo')
     and not exists (select 1 from public.comprobantes co join public.pagos g on g.id = co.pago_id
                      where g.pedido_id = pe.id and g.estado = 'pendiente' and co.estado_revision = 'en_revision');
  get diagnostics n = row_count;
  v := v || jsonb_build_object('b2_a_pendiente', n);
  update public.pedidos pe set estado = 'por_validar'
   where pe.estado = 'pendiente_pago'
     and (p_pedidos is null or pe.id = any (p_pedidos))
     and exists (select 1 from public.comprobantes co join public.pagos g on g.id = co.pago_id
                  where g.pedido_id = pe.id and g.estado = 'pendiente' and g.tipo = 'transferencia_manual'
                    and g.concepto in ('completo','anticipo') and co.estado_revision = 'en_revision');
  get diagnostics n = row_count;
  v := v || jsonb_build_object('b2_a_por_validar', n);

  -- B1 · plazos de los pagos iniciales pendientes de pedidos abiertos (solo donde falta).
  update public.pagos g
     set vence_en = case g.tipo
       when 'transferencia_manual' then greatest(g.creado_en + make_interval(hours => public._plazo('transferencia_horas')::int),
                                                 now() + interval '24 hours')
       when 'contra_entrega' then greatest(public._vence_contra_entrega(g.creado_en), now() + interval '24 hours')
       else g.creado_en + make_interval(hours => public._plazo('mercadopago_horas')::int) end
    from public.pedidos pe
   where pe.id = g.pedido_id and g.estado = 'pendiente' and g.vence_en is null
     and g.concepto in ('completo','anticipo')
     and g.tipo in ('transferencia_manual','contra_entrega','mercadopago')
     and pe.estado in ('pendiente_pago','por_validar')
     and (p_pedidos is null or pe.id = any (p_pedidos));
  get diagnostics n = row_count;
  v := v || jsonb_build_object('b1_plazos', n);

  -- B5 · preventas ya marcadas con anticipo aprobado.
  -- (a) «Liquidar» viejo sin comprobante (0034:847): vuelven a preventa_anticipo con 7 días.
  with x as (
    select pe.id as pedido_id, g.id as pago_id
      from public.pedidos pe
      join public.pagos g on g.pedido_id = pe.id and g.concepto = 'saldo' and g.estado = 'pendiente'
     where pe.estado = 'por_validar' and pe.preventa_lista_en is not null
       and not exists (select 1 from public.comprobantes co where co.pago_id = g.id and co.estado_revision = 'en_revision')
       and (p_pedidos is null or pe.id = any (p_pedidos))
  ), u as (
    update public.pagos g set vence_en = public._fin_de_dia(now() + v_liq)
      from x where g.id = x.pago_id
    returning x.pedido_id
  )
  update public.pedidos pe set estado = 'preventa_anticipo' from u where pe.id = u.pedido_id;
  get diagnostics n = row_count;
  v := v || jsonb_build_object('b5_regresan', n);

  -- (b) Apartar la pieza en orden de preventa_lista_en mientras alcance el disponible.
  n := 0;
  for r in
    select pi.id, pi.variante_id, pi.cantidad, pe.preventa_lista_en, pe.numero
      from public.pedido_items pi
      join public.pedidos pe on pe.id = pi.pedido_id
     where pe.preventa_lista_en is not null
       and pe.estado in ('preventa_anticipo','por_validar')
       and exists (select 1 from public.pagos g where g.pedido_id = pe.id and g.estado = 'aprobado'
                    and g.concepto in ('completo','anticipo'))
       and pi.es_preventa and pi.cancelado_en is null and pi.piezas_apartadas = 0
       and pi.saldo_monto > 0 and pi.variante_id is not null
       and (p_pedidos is null or pe.id = any (p_pedidos))
     order by pe.preventa_lista_en, pi.id
  loop
    update public.inventario i
       set stock_reservado = i.stock_reservado + r.cantidad, actualizado_en = now()
     where i.variante_id = r.variante_id and i.stock_actual - i.stock_reservado >= r.cantidad;
    if found then
      update public.pedido_items
         set piezas_apartadas = r.cantidad,
             llegada_registrada_en = coalesce(llegada_registrada_en, r.preventa_lista_en)
       where id = r.id;
      n := n + 1;
    else
      v_faltan := v_faltan || (r.numero || ' renglón ' || r.id::text);
    end if;
  end loop;
  v := v || jsonb_build_object('b5_apartados', n, 'b5_sin_pieza', to_jsonb(v_faltan));

  -- (c) Sin pago de saldo: se crea con su plazo.
  insert into public.pagos (pedido_id, tipo, monto, estado, concepto, vence_en)
  select pe.id, 'transferencia_manual', s.saldo, 'pendiente', 'saldo',
         greatest(public._fin_de_dia(pe.preventa_lista_en + v_liq), now() + interval '48 hours')
    from public.pedidos pe
    cross join lateral (select coalesce(sum(pi.saldo_monto), 0) as saldo
                          from public.pedido_items pi
                         where pi.pedido_id = pe.id and pi.es_preventa and pi.cancelado_en is null) s
   where pe.estado = 'preventa_anticipo' and pe.preventa_lista_en is not null and s.saldo > 0
     and exists (select 1 from public.pagos g where g.pedido_id = pe.id and g.estado = 'aprobado'
                  and g.concepto in ('completo','anticipo'))
     and not exists (select 1 from public.pagos g
                      where g.pedido_id = pe.id and g.concepto = 'saldo' and g.estado = 'pendiente')
     and (p_pedidos is null or pe.id = any (p_pedidos));
  get diagnostics n = row_count;
  v := v || jsonb_build_object('b5_saldos_creados', n);

  -- (d) Saldo pendiente sin plazo en una preventa marcada: el mismo plazo de (c).
  update public.pagos g
     set vence_en = greatest(public._fin_de_dia(pe.preventa_lista_en + v_liq), now() + interval '48 hours')
    from public.pedidos pe
   where pe.id = g.pedido_id and g.concepto = 'saldo' and g.estado = 'pendiente' and g.vence_en is null
     and pe.estado = 'preventa_anticipo' and pe.preventa_lista_en is not null
     and (p_pedidos is null or pe.id = any (p_pedidos));
  get diagnostics n = row_count;
  v := v || jsonb_build_object('b5_saldos_con_plazo', n);

  -- B6 · renglones de preventa: llegada prometida (fin de mes; el respaldo de 60
  -- días vale solo aquí), anticipo mínimo y llegada registrada de los ya marcados.
  update public.pedido_items pi
     set llegada_prometida = coalesce(pi.llegada_prometida, greatest(
           public._fin_de_mes(coalesce(
             (select pr.fecha_estimada_llegada
                from public.variantes va join public.productos pr on pr.id = va.producto_id
               where va.id = pi.variante_id),
             (pe.creado_en at time zone 'America/Mexico_City')::date + public._plazo('llegada_sin_fecha_dias')::int)),
           (pe.creado_en at time zone 'America/Mexico_City')::date)),
         anticipo_minimo = coalesce(pi.anticipo_minimo, pi.anticipo_monto),
         llegada_registrada_en = case
           when pi.llegada_registrada_en is null and pi.cancelado_en is null
                and (pe.preventa_lista_en is not null
                     or pe.estado in ('pagado','en_preparacion','enviado','en_reparto','entregado'))
           then coalesce(pe.preventa_lista_en,
                         (select min(ap.creado_en) from public.auditoria_pedidos ap
                           where ap.tabla = 'pedidos' and ap.registro_id = pe.id and ap.accion = 'UPDATE'
                             and ap.datos_despues ->> 'estado' = 'pagado'),
                         pe.creado_en)
           else pi.llegada_registrada_en end
    from public.pedidos pe
   where pe.id = pi.pedido_id and pi.es_preventa
     and (pi.llegada_prometida is null or pi.anticipo_minimo is null
          or (pi.llegada_registrada_en is null and pi.cancelado_en is null
              and (pe.preventa_lista_en is not null
                   or pe.estado in ('pagado','en_preparacion','enviado','en_reparto','entregado'))))
     and (p_pedidos is null or pe.id = any (p_pedidos));
  get diagnostics n = row_count;
  v := v || jsonb_build_object('b6_renglones', n);

  -- B7 · el pago inicial de un pedido con preventa es 'anticipo' (el sitio viejo
  -- solo distingue 'saldo': acciones-admin.ts:62-80, cuenta/pedidos/[numero]).
  update public.pagos g set concepto = 'anticipo'
   where g.concepto = 'completo'
     and exists (select 1 from public.pedido_items pi where pi.pedido_id = g.pedido_id and pi.es_preventa)
     and (p_pedidos is null or g.pedido_id = any (p_pedidos));
  get diagnostics n = row_count;
  v := v || jsonb_build_object('b7_anticipos', n);

  -- B8 · pagos iniciales de $0 pendientes de pedidos abiertos.
  n := 0;
  for r in
    select g.id from public.pagos g join public.pedidos pe on pe.id = g.pedido_id
     where g.estado = 'pendiente' and g.monto = 0 and g.concepto in ('completo','anticipo')
       and pe.estado in ('pendiente_pago','por_validar')
       and (p_pedidos is null or pe.id = any (p_pedidos))
     order by g.id
  loop
    perform public._aprobar_pago_sin_monto(r.id);
    n := n + 1;
  end loop;
  v := v || jsonb_build_object('b8_pagos_cero', n);

  -- B10 · compensaciones de legado de los saldos de preventas vencidas.
  n := 0;
  for r in
    select sf.id as saldo_id, sf.pedido_origen_id as pedido_id, sf.creado_en,
           coalesce(sf.monto_original, sf.monto) as monto, coalesce(pe.saldo_aplicado, 0) as saldo_aplicado,
           (select coalesce(sum(coalesce(g.monto_recibido, g.monto)), 0) from public.pagos g
             where g.pedido_id = pe.id and g.estado = 'aprobado') as pagado
      from public.saldos_a_favor sf
      join public.pedidos pe on pe.id = sf.pedido_origen_id
     where sf.origen = 'anticipo_no_liquidado' and pe.estado = 'cancelado'
       and not exists (select 1 from public.compensaciones k where k.saldo_id = sf.id)
       and (p_pedidos is null or pe.id = any (p_pedidos))
  loop
    continue when r.pagado + r.saldo_aplicado <= 0;
    insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago, monto_de_saldo, estado,
                                       opcion_elegida, monto_credito, saldo_id, elegido_en, elegido_por,
                                       sin_caducidad, nota, creado_en)
    values (r.pedido_id, 'no_liquidado', array['credito'], r.pagado, r.saldo_aplicado, 'credito_emitido',
            'credito', r.monto, r.saldo_id, r.creado_en, 'sistema', true, 'legado', r.creado_en);
    n := n + 1;
  end loop;
  v := v || jsonb_build_object('b10_compensaciones', n);

  perform set_config('saskesita.aviso_especifico', v_prev, true);
  return v;
end;
$$;
revoke all on function public._relleno_0036(uuid[]) from public, anon, authenticated, service_role;

-- [C] Informe genérico (B9; mapa §4.1). Ningún subplan lo edita: lista el md5
-- de cada función de public por nombre, así que cubre las de todos.
create or replace function public._informe_0036(p_relleno jsonb default null)
returns table (orden int, chequeo text, valor text)
language sql
stable
security definer
set search_path = ''
as $$
  select t.orden, t.chequeo, t.valor from (
    select 1 as orden, 'version_esquema' as chequeo, public.version_esquema()::text as valor
    union all
    select 2, 'relleno', coalesce(p_relleno::text, '(sin relleno)')
    union all
    select 3, 'cron_jobs',
           (select string_agg(j.jobid || ':' || j.jobname || ':' || j.schedule || ':' || j.active, ' | ' order by j.jobid)
              from cron.job j)
    union all
    select 4, 'descuadre_reservas (I4)',
           (select count(*)::text || coalesce(': ' || string_agg(left(d.variante_id::text, 8) || ' reservado '
                                                                || d.reservado || ' esperado ' || d.esperado, ', '), '')
              from public._descuadre_reservas() d)
    union all
    select 5, 'i1_por_validar_sin_ronda',
           (select count(*)::text || coalesce(': ' || string_agg(pe.numero, ', '), '')
              from public.pedidos pe
             where pe.estado = 'por_validar'
               and not exists (select 1 from public.comprobantes co join public.pagos g on g.id = co.pago_id
                                where g.pedido_id = pe.id and g.estado = 'pendiente' and co.estado_revision = 'en_revision'))
    union all
    select 6, 'i1_pendiente_pago_con_ronda',
           (select count(*)::text || coalesce(': ' || string_agg(pe.numero, ', '), '')
              from public.pedidos pe
             where pe.estado = 'pendiente_pago'
               and exists (select 1 from public.comprobantes co join public.pagos g on g.id = co.pago_id
                            where g.pedido_id = pe.id and g.estado = 'pendiente' and co.estado_revision = 'en_revision'))
    union all
    select 7, 'rechazos_de_legado_abiertos',
           (select count(*)::text || coalesce(': ' || string_agg(distinct pe.numero, ', '), '')
              from public.pagos g join public.pedidos pe on pe.id = g.pedido_id
             where g.tipo = 'transferencia_manual' and g.estado = 'rechazado' and pe.estado <> 'cancelado')
    union all
    select 8, 'preventas_sin_apartar_por_falta_de_pieza', coalesce(p_relleno -> 'b5_sin_pieza', '[]'::jsonb)::text
    union all
    select 9, 'contra_entrega_fuera_de_pendiente_con_pago_pendiente (tipo #1005)',
           (select count(*)::text || coalesce(': ' || string_agg(pe.numero || '=' || pe.estado, ', '), '')
              from public.pedidos pe
             where pe.metodo_pago = 'contra_entrega' and pe.estado not in ('pendiente_pago','cancelado')
               and exists (select 1 from public.pagos g where g.pedido_id = pe.id and g.estado = 'pendiente'))
    union all
    select 10, 'requiere_reembolso',
           (select count(*)::text || coalesce(': ' || string_agg(pe.numero, ', '), '')
              from public.pedidos pe where pe.requiere_reembolso)
    union all
    select 11, 'preventas_activas_con_fecha_vencida',
           (select count(*)::text || coalesce(': ' || string_agg(pr.nombre || ' (' || pr.fecha_estimada_llegada || ')', ', '), '')
              from public.productos pr
             where pr.es_preventa and pr.estado = 'activo' and pr.fecha_estimada_llegada < current_date)
    union all
    select 12, 'comprobantes_archivados_de_legado',
           (select count(*)::text from public.comprobantes co where co.origen = 'legado' and co.estado_revision = 'archivado')
    union all
    select 13, 'cancelados_por_origen',
           (select string_agg(x.o || '=' || x.n, ', ' order by x.o)
              from (select coalesce(pe.cancelado_origen, '(sin origen)') as o, count(*) as n
                      from public.pedidos pe where pe.estado = 'cancelado' group by 1) x)
    union all
    select (100 + row_number() over (order by p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid)))::int,
           'md5 ' || p.proname || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')',
           md5(p.prosrc)
      from pg_catalog.pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and not exists (select 1 from pg_catalog.pg_depend d
                        where d.classid = 'pg_catalog.pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
  ) t
  order by t.orden;
$$;
revoke all on function public._informe_0036(jsonb) from public, anon, authenticated, service_role;

-- Corre el relleno una vez y guarda sus conteos para el informe (después del commit).
create temp table if not exists _resultado_relleno_0036 (r jsonb);
truncate pg_temp._resultado_relleno_0036;
insert into pg_temp._resultado_relleno_0036 select public._relleno_0036();

-- ── R2 · triggers de comprobantes (Tarea 10) ────────────────────────────────

-- Trigger 1 (§2.1). Bloquea pago → pedido (orden de §3.1). El FOR UPDATE del
-- pago choca con el que toma liberar_reservas_vencidas (0035): una subida en
-- curso hace que el pedido se salte en esa corrida.
create or replace function public._comprobantes_antes_insertar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago    record;
  v_ped     record;
  v_vieja   boolean := coalesce(current_setting('saskesita.via_rpc', true), '') <> 'on'
                       and coalesce(auth.role(), '') in ('authenticated', 'anon');
  v_en_rev  int;
  v_total   int;
  v_rech    int;
  v_ultima  smallint;
  v_cerrada boolean;
begin
  select g.id, g.pedido_id, g.estado, g.tipo, g.cerrado_en into v_pago
    from public.pagos g where g.id = new.pago_id for update;
  if not found then
    raise exception 'PAGO_NO_ACEPTA_COMPROBANTE';
  end if;
  select p.estado, p.cancelado_origen, p.cancelado_en into v_ped
    from public.pedidos p where p.id = v_pago.pedido_id for update;
  if v_pago.estado <> 'pendiente' or v_pago.tipo <> 'transferencia_manual' or v_pago.cerrado_en is not null then
    raise exception 'PAGO_NO_ACEPTA_COMPROBANTE';
  end if;

  if v_vieja then
    -- Vía vieja (cuenta, 0002 + 0014), viva hasta la activación (3k).
    new.origen := 'cuenta';
    new.subido_por := auth.uid();
    new.subido_en := now();
    new.nota := null;
    new.sha256 := null;
    new.mime := null;
    new.tamano_bytes := null;
    new.acceso_id := null;
    if new.archivo_url is null or auth.uid() is null
       or new.archivo_url not like auth.uid()::text || '/%'
       or not exists (select 1 from storage.objects o
                       where o.bucket_id = 'comprobantes' and o.name = new.archivo_url) then
      raise exception 'RUTA_INVALIDA';
    end if;
  end if;
  new.estado_revision := 'en_revision';
  new.motivo_rechazo := null;
  new.tipo_rechazo := null;
  new.faltante := null;
  new.revisado_por := null;
  new.revisado_en := null;

  if v_ped.estado = 'cancelado' then
    if new.origen = 'panel' then
      null;  -- el panel adjunta en cualquier cancelado (v_pagos_tardios, 3b)
    elsif v_ped.cancelado_origen = any (case when v_vieja then array['plazo']
                                             else array['plazo','proveedor','clienta'] end)
          and v_ped.cancelado_en >= now() - make_interval(days => public._plazo('tardio_dias')::int) then
      null;  -- comprobante tardío
    else
      raise exception 'PEDIDO_CERRADO';
    end if;
  elsif v_ped.estado not in ('pendiente_pago','por_validar','preventa_anticipo') then
    raise exception 'PEDIDO_CERRADO';
  end if;

  -- §1.3: topes por pago, bajo el lock del pago.
  select count(*) filter (where c.estado_revision = 'en_revision'),
         count(*),
         count(distinct c.ronda) filter (where c.estado_revision = 'rechazado'
                                           and coalesce(c.tipo_rechazo, 'otro') <> 'monto_incompleto'),
         max(c.ronda)
    into v_en_rev, v_total, v_rech, v_ultima
    from public.comprobantes c where c.pago_id = new.pago_id;
  if v_en_rev >= public._plazo('max_en_revision')
     or v_total >= public._plazo('max_comprobantes')
     or v_rech >= public._plazo('max_rechazos') then
    raise exception 'LIMITE_COMPROBANTES';
  end if;
  -- La ronda sigue abierta mientras nada de ella se haya resuelto.
  select exists (select 1 from public.comprobantes c
                  where c.pago_id = new.pago_id and c.ronda = v_ultima
                    and c.estado_revision in ('aceptado','rechazado','archivado'))
    into v_cerrada;
  new.ronda := case when v_ultima is null then 1 when v_cerrada then v_ultima + 1 else v_ultima end;
  return new;
end;
$$;
revoke all on function public._comprobantes_antes_insertar() from public, anon, authenticated, service_role;

-- Trigger 2. El pedido ya quedó bloqueado en el BEFORE: el UPDATE condicional
-- lee ese estado y no pisa una cancelación concurrente.
create or replace function public._comprobantes_despues_insertar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pago   record;
  v_estado public.estado_pedido;
  v_prev   text := coalesce(current_setting('saskesita.aviso_especifico', true), '');
  v_datos  jsonb := jsonb_build_object('pago_id', new.pago_id, 'ronda', new.ronda);
  v_caduca timestamptz := now() + interval '24 hours';
begin
  select g.pedido_id, g.concepto into v_pago from public.pagos g where g.id = new.pago_id;
  select p.estado into v_estado from public.pedidos p where p.id = v_pago.pedido_id;

  perform set_config('saskesita.aviso_especifico', 'on', true);  -- sin aviso genérico (3f)
  if v_estado = 'pendiente_pago' and v_pago.concepto in ('completo','anticipo') then
    update public.pedidos set estado = 'por_validar' where id = v_pago.pedido_id and estado = 'pendiente_pago';
  elsif v_estado = 'preventa_anticipo' and v_pago.concepto = 'saldo' then
    update public.pedidos set estado = 'por_validar' where id = v_pago.pedido_id and estado = 'preventa_anticipo';
  end if;
  perform set_config('saskesita.aviso_especifico', v_prev, true);

  if v_estado = 'cancelado' then
    perform public._encolar_aviso(v_pago.pedido_id, 'comprobante_tardio_recibido', 'clienta', v_datos,
                                  'tardio:' || new.pago_id || ':' || new.ronda, v_caduca);
    perform public._encolar_aviso(v_pago.pedido_id, 'tienda_pago_tardio', 'tienda', v_datos,
                                  'tienda_comp:' || new.pago_id || ':' || new.ronda, v_caduca);
  else
    perform public._encolar_aviso(v_pago.pedido_id, 'comprobante_recibido', 'clienta', v_datos,
                                  'comp:' || new.pago_id || ':' || new.ronda, v_caduca);
    perform public._encolar_aviso(v_pago.pedido_id, 'tienda_comprobante', 'tienda', v_datos,
                                  'tienda_comp:' || new.pago_id || ':' || new.ronda, v_caduca);
  end if;
  return null;
end;
$$;
revoke all on function public._comprobantes_despues_insertar() from public, anon, authenticated, service_role;

-- Trigger 3. Las filas nunca se borran (0017) ni cambian de dueño o de archivo.
create or replace function public._comprobantes_inmutables()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.pago_id is distinct from old.pago_id
     or new.archivo_url is distinct from old.archivo_url
     or new.subido_en is distinct from old.subido_en
     or new.origen is distinct from old.origen
     or new.sha256 is distinct from old.sha256
     or new.acceso_id is distinct from old.acceso_id
     or new.ronda is distinct from old.ronda then
    raise exception 'TRANSICION_SOLO_POR_RPC';
  end if;
  if new.estado_revision is distinct from old.estado_revision
     and (old.estado_revision <> 'en_revision'
          or new.estado_revision not in ('aceptado','rechazado','sustituido','archivado')) then
    raise exception 'TRANSICION_SOLO_POR_RPC';
  end if;
  return new;
end;
$$;
revoke all on function public._comprobantes_inmutables() from public, anon, authenticated, service_role;

drop trigger if exists trg_comprobantes_antes_insertar on public.comprobantes;
create trigger trg_comprobantes_antes_insertar
  before insert on public.comprobantes
  for each row execute function public._comprobantes_antes_insertar();
drop trigger if exists trg_comprobantes_despues_insertar on public.comprobantes;
create trigger trg_comprobantes_despues_insertar
  after insert on public.comprobantes
  for each row execute function public._comprobantes_despues_insertar();
drop trigger if exists trg_comprobantes_inmutables on public.comprobantes;
create trigger trg_comprobantes_inmutables
  before update on public.comprobantes
  for each row execute function public._comprobantes_inmutables();

-- <<< 0036 §R

commit;


-- Informe (B9). Es la última consulta: el SQL Editor muestra su resultado.
-- Copia la tabla completa al runbook y compara los md5 con la base local.
select * from public._informe_0036((select r from pg_temp._resultado_relleno_0036 limit 1));
