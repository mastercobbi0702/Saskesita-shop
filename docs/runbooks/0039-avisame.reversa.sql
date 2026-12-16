-- Reversa de 0039_avisame.sql (fase 4). Descarta los avisos pendientes de
-- «Avísame», regresa los nombres de 3f y borra la tabla. Sin CASCADE.
begin;
drop trigger if exists trg_inventario_avisame on public.inventario;
drop trigger if exists trg_avisos_avisame on public.avisos;
update public.avisos set descartado_en = now(), ultimo_error = 'reversa_avisame'
 where tipo = 'avisame_disponible' and enviado_en is null and descartado_en is null;
do $$
begin
  if to_regprocedure('public._premisa_aviso_pedido(public.avisos)') is not null then
    drop function if exists public._premisa_aviso(public.avisos);
    alter function public._premisa_aviso_pedido(public.avisos) rename to _premisa_aviso;
  end if;
  if to_regprocedure('public._render_aviso_pedido(public.avisos)') is not null then
    drop function if exists public._render_aviso(public.avisos);
    alter function public._render_aviso_pedido(public.avisos) rename to _render_aviso;
  end if;
end $$;
drop function if exists public.suscribir_avisame(text, uuid, text);
drop function if exists public.baja_avisame(uuid);
drop function if exists public.demanda_avisame();
-- La fase 5 llama a este gancho: queda como su stub en lugar de borrarse.
create or replace function public._disparar_avisame_preventa(p_producto_id uuid)
returns int language sql volatile security definer set search_path = '' as $$ select 0 $$;
revoke all on function public._disparar_avisame_preventa(uuid) from public, anon, authenticated, service_role;
drop function if exists public._avisame_encolar(uuid);
drop function if exists public._avisame_por_inventario();
drop function if exists public._avisame_marcar_avisado();
drop function if exists public._avisame_comprable(public.avisame);
drop index if exists public.idx_avisos_avisame;
drop table if exists public.avisame;
commit;
