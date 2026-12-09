-- =============================================================================
-- 0041_preventas_cierre.sql · Fase 5 «Preventas de primera» · CIERRE
--
-- Valida el CHECK de la fecha estimada que 0040_preventas_de_primera.sql creó
-- NOT VALID (spec preventas §1: un CHECK NOT VALID ya se exige en todo UPDATE
-- posterior; aquí se comprueba también lo que ya existía). Re-ejecutable.
-- =============================================================================
begin;
set local lock_timeout = '5s';

do $$
declare
  v_n int;
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'chk_productos_preventa_fecha' and conrelid = 'public.productos'::regclass) then
    raise exception 'GUARDA_FASE5_CIERRE: falta 0040_preventas_de_primera; aplícala antes';
  end if;
  select count(*) into v_n from public.productos where es_preventa and fecha_estimada_llegada is null;
  if v_n > 0 then
    raise exception 'GUARDA_FASE5_CIERRE: % preventa(s) sin fecha estimada; captúralas antes', v_n;
  end if;
end $$;

alter table public.productos validate constraint chk_productos_preventa_fecha;

commit;
