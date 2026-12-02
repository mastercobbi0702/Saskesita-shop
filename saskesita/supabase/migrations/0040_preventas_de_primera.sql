-- =============================================================================
-- 0040_preventas_de_primera.sql · Fase 5 «Preventas de primera» · EXPAND
--
-- Spec: docs/superpowers/specs/2026-11-27-preventas-design.md (su Anexo A
-- prevalece). Parte de la 0036 y la 0037 (fase 3) aplicadas; plan:
-- docs/superpowers/plans/2026-11-30-fase5-preventas.md.
--
-- Re-ejecutable: add column if not exists, drop … if exists antes de cada
-- constraint y trigger, create or replace. Sin cambios a tipos enum. En
-- producción lo pega la usuaria en el SQL Editor (runbook 0040-preventas).
-- Su cierre (VALIDATE del CHECK de la fecha) es 0041_preventas_cierre.sql.
-- =============================================================================
begin;
set local lock_timeout = '5s';

-- >>> P0 guardas
do $$
declare
  v_n     int;
  v_lista text;
begin
  if to_regprocedure('public._registrar_llegada(uuid, uuid[])') is null
     or to_regprocedure('public._cancelar_renglones_preventa(uuid, uuid[], text, text)') is null then
    raise exception 'GUARDA_FASE5: falta la 0036 (fase 3); aplícala antes';
  end if;
  -- Spec §1, condición previa: ninguna preventa sin fecha estimada (LFPC 53 fr. IV).
  select count(*), left(string_agg(nombre || ' (' || id || ')', ', '), 1000) into v_n, v_lista
    from public.productos where es_preventa and fecha_estimada_llegada is null;
  if v_n > 0 then
    raise exception 'GUARDA_FASE5 fecha: % preventa(s) sin fecha estimada. La dueña la captura en el panel antes de aplicar: %',
      v_n, v_lista;
  end if;
end $$;
-- <<< P0

-- >>> P1 esquema (spec §1)
alter table public.productos
  add column if not exists preventa_cierre_en timestamptz,
  add column if not exists preventa_cupo int,
  add column if not exists preventa_limite_por_persona int,
  add column if not exists preventa_cancelada_en timestamptz;
comment on column public.productos.preventa_cierre_en is 'Fase 5: después de esta hora ya no se aparta. null = sin cierre.';
comment on column public.productos.preventa_cupo is 'Fase 5: piezas máximas en preventa (todas las variantes). null = sin límite.';
comment on column public.productos.preventa_limite_por_persona is 'Fase 5: piezas máximas por clienta (mismo correo o teléfono), sumando sus pedidos.';

alter table public.productos drop constraint if exists chk_productos_preventa_cupo;
alter table public.productos add constraint chk_productos_preventa_cupo
  check (preventa_cupo is null or preventa_cupo > 0);
alter table public.productos drop constraint if exists chk_productos_preventa_limite;
alter table public.productos add constraint chk_productos_preventa_limite
  check (preventa_limite_por_persona is null or preventa_limite_por_persona > 0);

-- Fecha obligatoria en preventa: NOT VALID aquí (se exige en todo INSERT/UPDATE
-- desde ya); la valida 0041. Solo se crea si no existe, para que re-aplicar esta
-- migración no quite la validación que hizo el cierre.
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'chk_productos_preventa_fecha' and conrelid = 'public.productos'::regclass) then
    alter table public.productos add constraint chk_productos_preventa_fecha
      check (not es_preventa or fecha_estimada_llegada is not null) not valid;
  end if;
end $$;

-- D6: la clienta saltada a mano conserva su lugar para la próxima llegada.
alter table public.pedido_items add column if not exists saltado_en timestamptz;
comment on column public.pedido_items.saltado_en is 'Fase 5 (D6): la dueña la saltó en la fila; la siguiente llegada con piezas nuevas la regresa.';

-- La fila y el cupo leen los renglones de preventa por variante.
create index if not exists idx_items_preventa_variante on public.pedido_items(variante_id) where es_preventa;
-- <<< P1

-- >>> P2 cupo y resumen (Tarea 2)
-- <<< P2

-- >>> P3 reglas al apartar (Tarea 2)
-- <<< P3

-- >>> P4 crear_pedido (Tarea 2)
-- <<< P4

-- >>> P5 fila y reparto (Tareas 3 y 4)
-- <<< P5

-- >>> P6 producto y panel (Tareas 5 y 6)
-- <<< P6

commit;
