#!/usr/bin/env bash
# Respaldo diario (Parte 3) · vuelca la base de DB_URL en CARPETA, en solo lectura.
#   DB_URL=… bash scripts/respaldo/volcar-base.sh CARPETA     (DB_URL nunca se imprime)
# Deja:
#   roles.sql             supabase db dump --role-only
#   schema.sql            supabase db dump (esquema; excluye auth, storage, cron, net…)
#   data.sql              supabase db dump --data-only --use-copy. pg_dump corre con --schema '*', que
#                         no vuelca las tablas de configuración de las extensiones: no trae cron.job ni
#                         vault.secrets (se excluyen también a mano, por si una CLI futura los trajera),
#                         ni bitácoras ni la cola de pg_net (una restauración nunca debe volver a mandar
#                         esas llamadas)
#   extras.sql            consulta-extras.sql: políticas y disparadores propios sobre auth y storage, las
#                         tareas de pg_cron (cron.schedule) y solo los NOMBRES de Vault (comentarios)
#   ultima-migracion.txt  la versión más alta del historial de migraciones (informativa: el
#                         historial no viaja en el respaldo)
# Solo imprime tamaños y cifras. Necesita Docker (supabase db dump) y psql. Salidas: 0 bien; 1 error.
set -euo pipefail
DIR=${1:-}
[ -n "$DIR" ] || { echo "uso: volcar-base.sh CARPETA" >&2; exit 1; }
[ -n "${DB_URL:-}" ] || { echo "volcar-base: falta DB_URL." >&2; exit 1; }
AQUI=$(cd "$(dirname "$0")" && pwd)
export PGAPPNAME=saskesita-respaldo-diario PGCONNECT_TIMEOUT=15
mkdir -p "$DIR"
LOG=$(mktemp)
trap 'rm -f "$LOG"' EXIT
tapar() { sed -E 's#postgres(ql)?://[^[:space:]"]*#<cadena oculta>#g'; }
falla() { echo "volcar-base: $1" >&2; tail -4 "$LOG" | tapar >&2; exit 1; }
peso() { wc -c <"$DIR/$1" | tr -d ' '; }
volcar() {   # volcar ARCHIVO [opciones de supabase db dump…]
  local f=$1; shift
  supabase db dump --remote="$DB_URL" ${1+"$@"} -f "$DIR/$f" >"$LOG" 2>&1 || falla "supabase db dump (${f}) falló:"
}
volcar roles.sql --role-only
volcar schema.sql
volcar data.sql --data-only --use-copy \
  -x storage.buckets_vectors -x storage.vector_indexes \
  -x cron.job -x cron.job_run_details -x net._http_response -x net.http_request_queue -x vault.secrets
{
  echo "-- extras.sql (volcar-base.sh): políticas y disparadores propios de auth y storage, tareas de pg_cron"
  echo "-- y solo los nombres de los secretos de Vault. Va después de los datos (restaurar-base.sh)."
  psql "$DB_URL" -X -q -A -t -v ON_ERROR_STOP=1 \
    -c "set default_transaction_read_only = on" -c "set search_path = ''" -f "$AQUI/consulta-extras.sql"
} >"$DIR/extras.sql" 2>"$LOG" || falla "no pude leer las políticas, los disparadores, las tareas de pg_cron y los nombres de Vault:"
psql "$DB_URL" -X -q -A -t -v ON_ERROR_STOP=1 -c "set default_transaction_read_only = on" -f - \
  >"$DIR/ultima-migracion.txt" 2>"$LOG" <<'SQL' || falla "no pude leer la última migración:"
select coalesce((
  select (xpath('/row/m/text()', query_to_xml(
            'select max(version) as m from supabase_migrations.schema_migrations where version ~ ''^[0-9]{4}$''',
            false, true, '')))[1]::text
   where to_regclass('supabase_migrations.schema_migrations') is not null), '');
SQL
pol=$(grep -c '^create policy ' "$DIR/extras.sql" || true)
dis=$(grep -cE '^CREATE (CONSTRAINT )?TRIGGER ' "$DIR/extras.sql" || true)
cro=$(grep -c '^select cron\.schedule(' "$DIR/extras.sql" || true)
vau=$(grep -c '^-- vault: ' "$DIR/extras.sql" || true)
ult=$(tr -d '[:space:]' <"$DIR/ultima-migracion.txt")
echo "Volcado: roles $(peso roles.sql) bytes, esquema $(peso schema.sql) bytes, datos $(peso data.sql) bytes; extras: ${pol} políticas y ${dis} disparadores de auth y storage, ${cro} tareas de pg_cron y ${vau} nombres de Vault; última migración ${ult:-?}."
