-- ============================================================================
-- Saskesita · 0039 · «Avísame» (fase 4, Sección 3 §7; sobre el PR #68)
--
-- Lista de espera de lo que no se puede comprar: reposición de una variante
-- agotada, un lugar en una preventa llena y una preventa que vuelve a abrir.
-- El correo sale por la bandeja `avisos` de la fase 3: tipo
-- `avisame_disponible`, caduca a las 48 h, premisa «sigue comprable» y un
-- aviso vivo por persona. La fase 5 llama a _disparar_avisame_preventa()
-- cuando se libera cupo o se mueve el cierre de una preventa.
--
-- Precondición: 0036 (fase 3) aplicada. Idempotente: se puede correr dos veces.
-- Reversa: docs/runbooks/0039-avisame.reversa.sql
-- ============================================================================
begin;

do $$
begin
  if to_regclass('public.avisos') is null
     or to_regprocedure('public._encolar_aviso(uuid, text, text, jsonb, text, timestamptz, timestamptz)') is null then
    raise exception 'Falta la 0036 (fase 3, pedido confiable): aplícala primero';
  end if;
end $$;

-- ── 1. Tabla: solo la escriben y la leen las funciones de abajo ──────────────
create table if not exists public.avisame (
  id          uuid primary key default gen_random_uuid(),
  tipo        text not null check (tipo in ('reposicion', 'preventa_lugar', 'preventa_reabre')),
  variante_id uuid references public.variantes(id) on delete cascade,
  producto_id uuid references public.productos(id) on delete cascade,
  email       text not null
              check (length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  baja_token  uuid not null default gen_random_uuid() unique,
  creado_en   timestamptz not null default now(),
  avisado_en  timestamptz,
  constraint avisame_objetivo check (
    (tipo = 'reposicion' and variante_id is not null and producto_id is null)
    or (tipo <> 'reposicion' and producto_id is not null and variante_id is null))
);
comment on table public.avisame is
  '«Avísame» (fase 4): quién espera qué. Solo el servidor escribe (suscribir_avisame, baja_avisame).';

-- Una suscripción pendiente por persona y objetivo (S2).
create unique index if not exists avisame_pendiente_unico
  on public.avisame (tipo, (coalesce(variante_id, producto_id)), email) where avisado_en is null;
create index if not exists idx_avisame_variante on public.avisame (variante_id) where avisado_en is null;
create index if not exists idx_avisame_producto on public.avisame (producto_id) where avisado_en is null;
create index if not exists idx_avisos_avisame
  on public.avisos ((datos->>'avisame_id')) where tipo = 'avisame_disponible';

alter table public.avisame enable row level security;
alter table public.avisame force row level security;
revoke all on table public.avisame from anon, authenticated;

-- ── 2. ¿Sigue comprable? [C] · la única dueña de la premisa (S22) ────────────
-- Reposición: la variante tiene piezas disponibles. Preventa («lugar» y «reabre»):
-- activa, no cancelada, con el cierre en el futuro (o sin cierre) y con lugares. El
-- cierre y el cupo son de la fase 5 (`preventa_cierre_en`, `preventa_resumen`): se
-- leen solo si ya existen; sin ellos no hay forma de saber si se puede apartar y no
-- se avisa nada. La fase 5 NO redefine esta función: su gancho la consulta.
create or replace function public._avisame_comprable(p_a public.avisame)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ok boolean;
begin
  if p_a.tipo = 'reposicion' then
    return exists (
      select 1
        from public.variantes v
        join public.productos p on p.id = v.producto_id
        join public.inventario i on i.variante_id = v.id
       where v.id = p_a.variante_id and v.activo and p.estado = 'activo' and not p.es_preventa
         and i.stock_actual - i.stock_reservado > 0);
  end if;

  if to_regprocedure('public.preventa_resumen(uuid[])') is null
     or not exists (select 1 from pg_attribute
                     where attrelid = 'public.productos'::regclass
                       and attname = 'preventa_cierre_en' and not attisdropped) then
    return false;
  end if;
  -- SQL dinámico: esta migración se aplica antes que la de la fase 5 y la columna
  -- todavía puede no existir. lugares_restantes null = preventa sin cupo.
  execute $q$
    select pr.estado = 'activo' and pr.es_preventa and pr.preventa_cancelada_en is null
           and (pr.preventa_cierre_en is null or pr.preventa_cierre_en > now())
           and coalesce((select r.lugares_restantes from public.preventa_resumen(array[pr.id]) r), 1) > 0
      from public.productos pr
     where pr.id = $1
  $q$ into v_ok using p_a.producto_id;
  return coalesce(v_ok, false);
end;
$$;
revoke all on function public._avisame_comprable(public.avisame) from public, anon, authenticated, service_role;

-- ── 3. Encolar [C]: un aviso vivo por persona (también lo llama la fase 5) ──
-- Devuelve el id del aviso que quedó VIVO, o null si no hay nada que esperar: ya está
-- avisada, ya tiene un aviso vivo o la tienda apagada lo dejó descartado ('inactivo').
create or replace function public._avisame_encolar(p_avisame_id uuid)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if not exists (select 1 from public.avisame a where a.id = p_avisame_id and a.avisado_en is null) then
    return null;
  end if;
  if exists (select 1 from public.avisos av
              where av.tipo = 'avisame_disponible' and av.datos->>'avisame_id' = p_avisame_id::text
                and av.enviado_en is null and av.descartado_en is null) then
    return null;
  end if;
  -- La clave cambia en cada encolado (microsegundos de reloj, no txid_current): con la
  -- misma clave _encolar_aviso devolvería el aviso anterior (quizá descartado) en vez
  -- de crear otro, p. ej. dos subidas dentro de una misma transacción.
  v_id := public._encolar_aviso(
    null, 'avisame_disponible', 'clienta',
    jsonb_build_object('avisame_id', p_avisame_id),
    'avisame:' || p_avisame_id || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint,
    now() + interval '48 hours');
  -- Con la tienda apagada _encolar_aviso lo deja descartado: no cuenta como encolado.
  if exists (select 1 from public.avisos av where av.id = v_id and av.descartado_en is not null) then
    return null;
  end if;
  return v_id;
end;
$$;
revoke all on function public._avisame_encolar(uuid) from public, anon, authenticated, service_role;

-- ── 4. Disparo por inventario: el disponible pasa de ≤ 0 a > 0 ───────────────
-- Cubre ajustar_inventario, la llegada de piezas y las reservas que se liberan.
create or replace function public._avisame_por_inventario()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(old.stock_actual, 0) - coalesce(old.stock_reservado, 0) <= 0
     and new.stock_actual - new.stock_reservado > 0 then
    perform public._avisame_encolar(a.id)
       from public.avisame a
      where a.tipo = 'reposicion' and a.variante_id = new.variante_id and a.avisado_en is null;
  end if;
  return null;
end;
$$;
revoke all on function public._avisame_por_inventario() from public, anon, authenticated, service_role;
drop trigger if exists trg_inventario_avisame on public.inventario;
create trigger trg_inventario_avisame
  after update of stock_actual, stock_reservado on public.inventario
  for each row execute function public._avisame_por_inventario();

-- ── 4b. Disparo de preventa [C]: contrato con la fase 5 ──────────────────────
-- La fase 5 lo llama cuando se libera cupo y en CUALQUIER cambio de
-- preventa_cierre_en o preventa_cupo (también al cerrar antes o bajar el cupo).
-- Encola a quien espera ese producto solo si ya se puede apartar
-- (_avisame_comprable decide, S22) y devuelve cuántos avisos VIVOS encoló. Si la
-- fase 5 llegó antes con su stub `select 0`, este create or replace lo reemplaza.
create or replace function public._disparar_avisame_preventa(p_producto_id uuid)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_a public.avisame;
  v_n int := 0;
begin
  for v_a in
    select * from public.avisame a
     where a.producto_id = p_producto_id and a.avisado_en is null
       and a.tipo in ('preventa_lugar', 'preventa_reabre')
  loop
    if public._avisame_comprable(v_a) and public._avisame_encolar(v_a.id) is not null then
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end;
$$;
revoke all on function public._disparar_avisame_preventa(uuid) from public, anon, authenticated, service_role;

-- ── 5. Al salir el correo, la persona queda avisada (S2) ──────────────────────
create or replace function public._avisame_marcar_avisado()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.avisame set avisado_en = new.enviado_en
   where id = nullif(new.datos->>'avisame_id', '')::uuid and avisado_en is null;
  return null;
end;
$$;
revoke all on function public._avisame_marcar_avisado() from public, anon, authenticated, service_role;
drop trigger if exists trg_avisos_avisame on public.avisos;
create trigger trg_avisos_avisame
  after update of enviado_en on public.avisos
  for each row
  when (new.tipo = 'avisame_disponible' and old.enviado_en is null and new.enviado_en is not null)
  execute function public._avisame_marcar_avisado();

-- ── 6. Premisa y render: envoltorios sobre los de la 0036 §F (S1) ────────────
-- Los cuerpos de 3f quedan con sufijo _pedido; tomar_avisos sigue llamando
-- _premisa_aviso/_render_aviso y ahora entra por aquí.
do $$
begin
  if to_regprocedure('public._premisa_aviso_pedido(public.avisos)') is null then
    alter function public._premisa_aviso(public.avisos) rename to _premisa_aviso_pedido;
  end if;
  if to_regprocedure('public._render_aviso_pedido(public.avisos)') is null then
    alter function public._render_aviso(public.avisos) rename to _render_aviso_pedido;
  end if;
end $$;

create or replace function public._premisa_aviso(p_aviso public.avisos)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_aviso.tipo = 'avisame_disponible' then
    return coalesce((select a.avisado_en is null and public._avisame_comprable(a)
                       from public.avisame a
                      where a.id = nullif(p_aviso.datos->>'avisame_id', '')::uuid), false);
  end if;
  return public._premisa_aviso_pedido(p_aviso);
end;
$$;
revoke all on function public._premisa_aviso(public.avisos) from public, anon, authenticated, service_role;

create or replace function public._render_aviso(p_aviso public.avisos)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_proveedor jsonb := coalesce(public._config('proveedor'), '{}'::jsonb);
  v_contacto  jsonb := coalesce(public._config('contacto'), '{}'::jsonb);
  v_render    jsonb;
begin
  if p_aviso.tipo <> 'avisame_disponible' then
    return public._render_aviso_pedido(p_aviso);
  end if;
  select jsonb_build_object(
           'v', 1,
           'tipo', p_aviso.tipo,
           'para', jsonb_build_array(a.email),
           'tienda', jsonb_build_object(
              'nombre', coalesce(v_proveedor->>'nombre_comercial', 'Saskesita'),
              'horario', public._config('horario_atencion')->>'texto',
              -- Sin pedido no hay mensaje de WhatsApp prellenado que tenga sentido.
              'whatsapp', null,
              'correo', coalesce(v_proveedor->>'correo', v_contacto->>'email')),
           'proveedor', v_proveedor,
           'datos', p_aviso.datos || jsonb_build_object(
              'tipo_avisame', a.tipo,
              'producto', p.nombre,
              'slug', p.slug,
              'variante', nullif(btrim(concat_ws(' · ', v.talla, v.color)), ''),
              'baja_token', a.baja_token),
           'pedido', null, 'terminos_vigentes', null, 'renglones', '[]'::jsonb, 'pago', null,
           'datos_bancarios', null, 'preventa', null, 'compensaciones', '[]'::jsonb,
           'devolucion', null, 'saldo', null, 'tiempos_entrega', null)
    into v_render
    from public.avisame a
    left join public.variantes v on v.id = a.variante_id
    join public.productos p on p.id = coalesce(a.producto_id, v.producto_id)
   where a.id = nullif(p_aviso.datos->>'avisame_id', '')::uuid;
  return v_render;
end;
$$;
revoke all on function public._render_aviso(public.avisos) from public, anon, authenticated, service_role;

-- ── 7. RPC de la tienda web [S] ───────────────────────────────────────────────
create or replace function public.suscribir_avisame(p_tipo text, p_objetivo uuid, p_email text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_email  text := lower(btrim(coalesce(p_email, '')));
  v_estado text;
begin
  perform public._solo_servidor();
  if length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    return 'invalido';
  end if;
  if p_tipo = 'reposicion' then
    select case when coalesce(i.stock_actual - i.stock_reservado, 0) > 0 then 'disponible' else 'ok' end
      into v_estado
      from public.variantes v
      join public.productos p on p.id = v.producto_id
      left join public.inventario i on i.variante_id = v.id
     where v.id = p_objetivo and v.activo and p.estado = 'activo' and not p.es_preventa;
    if v_estado is null then return 'no_disponible'; end if;
    if v_estado = 'disponible' then return 'disponible'; end if;
    insert into public.avisame (tipo, variante_id, email)
    values ('reposicion', p_objetivo, v_email)
    on conflict (tipo, (coalesce(variante_id, producto_id)), email) where avisado_en is null do nothing;
  elsif p_tipo in ('preventa_lugar', 'preventa_reabre') then
    if not exists (select 1 from public.productos p
                    where p.id = p_objetivo and p.estado = 'activo' and p.es_preventa
                      and p.preventa_cancelada_en is null) then
      return 'no_disponible';
    end if;
    insert into public.avisame (tipo, producto_id, email)
    values (p_tipo, p_objetivo, v_email)
    on conflict (tipo, (coalesce(variante_id, producto_id)), email) where avisado_en is null do nothing;
  else
    return 'tipo_invalido';
  end if;
  -- Anti-enumeración: «ok» también si ya estaba apuntada.
  return 'ok';
end;
$$;
revoke all on function public.suscribir_avisame(text, uuid, text) from public, anon, authenticated;
grant execute on function public.suscribir_avisame(text, uuid, text) to service_role;

create or replace function public.baja_avisame(p_token uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public._solo_servidor();
  delete from public.avisame where baja_token = p_token;
  return found;
end;
$$;
revoke all on function public.baja_avisame(uuid) from public, anon, authenticated;
grant execute on function public.baja_avisame(uuid) to service_role;

-- ── 8. Demanda para el panel [P: administradora, almacen] (del PR #68) ────────
create or replace function public.demanda_avisame()
returns table (tipo text, objetivo_id uuid, producto text, variante_desc text,
               disponible int, en_espera bigint, sin_avisar bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.es_personal('{administradora,almacen}') then
    raise exception 'ROL_INSUFICIENTE';
  end if;
  return query
  select a.tipo,
         coalesce(a.variante_id, a.producto_id),
         p.nombre,
         nullif(btrim(concat_ws(' · ', v.talla, v.color)), ''),
         coalesce(i.stock_actual - i.stock_reservado, 0)::int,
         count(*),
         count(*) filter (where a.avisado_en is null)
    from public.avisame a
    left join public.variantes v on v.id = a.variante_id
    join public.productos p on p.id = coalesce(a.producto_id, v.producto_id)
    left join public.inventario i on i.variante_id = a.variante_id
   group by a.tipo, coalesce(a.variante_id, a.producto_id), p.nombre, v.talla, v.color,
            i.stock_actual, i.stock_reservado
   order by count(*) filter (where a.avisado_en is null) desc, count(*) desc;
end;
$$;
revoke all on function public.demanda_avisame() from public, anon, authenticated;
grant execute on function public.demanda_avisame() to authenticated;

commit;
