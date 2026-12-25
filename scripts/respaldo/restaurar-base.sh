#!/usr/bin/env bash
# Respaldo (Parte 3) · restaura un paquete de la base y lo compara con su inventario.
#   PGHOST=… PGPORT=… PGUSER=… PGPASSWORD=… PGDATABASE=… [PGSSLMODE=…] \
#     bash scripts/respaldo/restaurar-base.sh CARPETA [--pausar-cron]
# CARPETA: roles.sql, schema.sql, extras.sql, data.sql y manifiesto.json ya descifrados.
# La base destino debe estar VACÍA (un proyecto nuevo de Supabase o la pila temporal): nunca se
# restaura encima de datos.
#
# Orden y por qué:
#   1. Columnas: las tablas de auth y storage las crea la plataforma, no el respaldo. Si el destino
#      es de una versión sin alguna columna que los datos llenan, se detiene antes de tocar nada.
#      Los COPY sin filas se quitan antes (no traen nada y pueden ser de tablas que el destino no tiene).
#   2. Vacío: public no debe tener tablas.
#   3. UNA transacción (--single-transaction, ON_ERROR_STOP): roles → esquema (crea pg_cron y Vault)
#      → datos con session_replication_role = replica (sin disparadores ni llaves foráneas: el volcado
#      no viene en orden de dependencias y trg_crear_cliente no debe duplicar clientas) → extras, ya en
#      origin: políticas y disparadores de auth y storage (llaman a funciones del esquema), las tareas
#      de pg_cron (cron.schedule; el volcado de datos no trae cron.job) y los nombres de Vault (solo
#      comentarios) → cierre: pausa TODAS las tareas antes del commit, también en la restauración de
#      verdad, así ninguna corre, llama a nada ni cambia filas mientras se compara. Los datos traen las
#      filas de storage.buckets y storage.objects; los archivos se suben después con
#      «respaldar-archivos.mjs restaurar» (upsert).
#   4. Compara: version_esquema, filas por tabla, extras, las tareas de pg_cron (por nombre) e invariantes.
#   5. Sin --pausar-cron (restauración de verdad), ya comparada: si la base cuadra con el inventario
#      (salida 0 o 5), vuelve a activar las tareas que el respaldo traía activas («inventario.mjs
#      activar»; las que venían pausadas siguen así); si no cuadra (4), se quedan TODAS pausadas y lo
#      dice. Al final dice qué secretos de Vault crear a mano (solo nombres y de dónde sale cada valor:
#      el respaldo nunca trae valores). Con --pausar-cron («revisar» y la prueba semanal) se quedan
#      todas pausadas.
# Solo imprime cifras: un error en los datos sale solo con su SQLSTATE (nunca el renglón).
# Salidas: 0 bien; 1 error o destino con datos; 3 faltan columnas; 4 no cuadra con el inventario;
# 5 las invariantes I1–I9 no salen vacías.
set -euo pipefail
falla() { echo "restaurar-base: $1" >&2; exit "${2:-1}"; }
# Un segundo argumento distinto de --pausar-cron (o uno de más) se rechaza: si no, restauraría de verdad.
USO="uso: restaurar-base.sh CARPETA [--pausar-cron]"
DIR=${1:-}; PAUSAR=false
[ $# -le 2 ] || falla "$USO"
case "${2:-}" in
  "") ;;
  --pausar-cron) PAUSAR=true ;;
  *) falla "$USO" ;;
esac
[ -n "$DIR" ] || falla "$USO"
AQUI=$(cd "$(dirname "$0")" && pwd)
INVENTARIO="$AQUI/inventario.mjs"
INVARIANTES=${INVARIANTES:-$AQUI/../../saskesita/supabase/snippets/invariantes_pedido_confiable.sql}
export PGAPPNAME=saskesita-restaurar PGCONNECT_TIMEOUT=15
for f in roles.sql schema.sql extras.sql data.sql manifiesto.json; do
  [ -f "$DIR/$f" ] || falla "falta $f en la carpeta."
done
[ -f "$INVARIANTES" ] || falla "no encuentro las invariantes (invariantes_pedido_confiable.sql)."
[ -n "${PGHOST:-}" ] && [ -n "${PGPORT:-}" ] || falla "faltan PGHOST y PGPORT de la base destino."
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
q() { psql -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }

# 1. Columnas de auth y storage (sin tocar nada)
node "$INVENTARIO" filtrar "$DIR/data.sql" "$T/data.sql"
node "$INVENTARIO" columnas "$T/data.sql" >"$T/columnas.sql"
if ! q -f "$T/columnas.sql" >/dev/null 2>"$T/err"; then
  if grep -q RESTAURAR_COLUMNAS_FALTAN "$T/err"; then
    grep -o 'RESTAURAR_COLUMNAS_FALTAN: .*' "$T/err" | head -1 >&2
    falla "el destino no tiene columnas de auth o storage que el respaldo llena: su versión de Supabase es más vieja que la del respaldo. No se restauró nada." 3
  fi
  head -3 "$T/err" >&2
  falla "no me pude conectar a la base destino (o no pude revisar sus columnas)."
fi
echo "Columnas: el destino tiene todas las de auth y storage que el respaldo llena."

# 2. Destino vacío
n=$(q -c "select count(*) from pg_catalog.pg_tables where schemaname = 'public'" 2>"$T/err") \
  || { head -3 "$T/err" >&2; falla "no me pude conectar a la base destino."; }
[ "$n" = 0 ] || falla "la base destino no está vacía (public tiene ${n} tablas). Restaura solo en un proyecto nuevo."

# 3. Una sola transacción
sed -E '/cli_login_postgres/ s/^/-- (restaurar-base) /' "$DIR/roles.sql" >"$T/roles.sql"
sed -E 's/^(ALTER .* OWNER TO "supabase_admin";)$/-- (restaurar-base) \1/' "$DIR/schema.sql" >"$T/schema.sql"
cat >"$T/cierre.sql" <<'SQL'
-- Todas las tareas de pg_cron quedan inactivas antes del commit: ninguna corre ni cambia filas mientras
-- se compara con el inventario. Sin --pausar-cron, el paso 5 vuelve a activar las que venían activas.
do $cierre$
begin
  if to_regclass('cron.job') is not null then
    perform cron.alter_job(j.jobid, active := false) from cron.job j;
  end if;
end $cierre$;
SQL
if ! psql -X -q -v ON_ERROR_STOP=1 --single-transaction -P pager=off \
    -f "$T/roles.sql" -f "$T/schema.sql" \
    -c '\set VERBOSITY sqlstate' -c '\set SHOW_CONTEXT never' \
    -c 'set session_replication_role = replica' -f "$T/data.sql" \
    -c '\set VERBOSITY default' -c 'set session_replication_role = origin' \
    -f "$DIR/extras.sql" -f "$T/cierre.sql" >"$T/salida" 2>"$T/err"; then
  grep -E 'ERROR|FATAL' "$T/err" | head -3 >&2 || true
  falla "psql falló al restaurar; como era una sola transacción, el destino quedó como estaba."
fi
echo "Base restaurada en una sola transacción (roles, esquema, datos y extras)."

# 4. Comparar con el inventario
cod=0
ESP=$(node "$INVENTARIO" campo "$DIR/manifiesto.json" version_esquema)
V=$(q -c "select public.version_esquema()" 2>"$T/err") || { head -3 "$T/err" >&2; falla "no pude leer version_esquema() en el destino."; }
if [ "$V" = "$ESP" ]; then
  echo "version_esquema ${V}, igual al inventario."
else
  echo "  ✗ version_esquema: inventario ${ESP}, restaurada ${V}"; cod=4
fi
node "$INVENTARIO" conteos "$DIR/manifiesto.json" >"$T/conteos.sql"
q -F '|' -f "$T/conteos.sql" >"$T/conteos.txt" 2>"$T/err" || { head -3 "$T/err" >&2; falla "no pude contar las filas del destino."; }
rc=0
node "$INVENTARIO" comparar "$DIR/manifiesto.json" "$T/conteos.txt" || rc=$?
case "$rc" in 0) ;; 4) cod=4 ;; *) falla "no pude comparar las filas con el inventario." ;; esac
ESP_P=$(node "$INVENTARIO" campo "$DIR/manifiesto.json" extras.politicas)
ESP_D=$(node "$INVENTARIO" campo "$DIR/manifiesto.json" extras.disparadores)
q -c "set search_path = ''" -f "$AQUI/consulta-extras.sql" >"$T/extras-destino.sql" 2>"$T/err" \
  || { head -3 "$T/err" >&2; falla "no pude leer las políticas y los disparadores del destino."; }
P=$(grep -c '^create policy ' "$T/extras-destino.sql" || true)
D=$(grep -cE '^CREATE (CONSTRAINT )?TRIGGER ' "$T/extras-destino.sql" || true)
if [ "$P" = "$ESP_P" ] && [ "$D" = "$ESP_D" ]; then
  echo "Extras: ${P} políticas y ${D} disparadores de auth y storage, iguales al inventario."
else
  echo "  ✗ extras: inventario ${ESP_P} políticas y ${ESP_D} disparadores; restaurada ${P} y ${D}"; cod=4
fi
HAY_CRON=$(q -c "select to_regclass('cron.job') is not null" 2>"$T/err") \
  || { head -3 "$T/err" >&2; falla "no pude leer las tareas de pg_cron del destino."; }
if [ "$HAY_CRON" = t ]; then
  q -F '|' -c "select coalesce(jobname, ''), active from cron.job order by 1" >"$T/cron.txt" 2>"$T/err" \
    || { head -3 "$T/err" >&2; falla "no pude leer las tareas de pg_cron del destino."; }
else
  : >"$T/cron.txt"
fi
rc=0
node "$INVENTARIO" cron "$DIR/manifiesto.json" "$T/cron.txt" || rc=$?
case "$rc" in 0) ;; 4) cod=4 ;; *) falla "no pude comparar las tareas de pg_cron con el inventario." ;; esac
q -F '|' -f "$INVARIANTES" >"$T/inv.txt" 2>"$T/err" || { head -3 "$T/err" >&2; falla "no pude correr las invariantes."; }
if [ -s "$T/inv.txt" ]; then
  echo "Invariantes: $(cut -d'|' -f1 "$T/inv.txt" | sort | uniq -c | awk '{printf "%s%s %s", (NR > 1 ? "; " : ""), $2, $1}')."
  if [ "$cod" = 0 ]; then cod=5; fi
else
  echo "Invariantes I1–I9: vacías."
fi
if [ "$cod" = 0 ]; then echo "Restauración de la base: todo cuadra con el inventario."; fi

# 5. Restauración de verdad: con la base ya comparada (con las tareas pausadas), vuelven a correr las que
#    el respaldo traía activas; si no cuadra, se quedan pausadas. Los secretos de Vault se crean a mano.
if [ "$PAUSAR" = false ]; then
  if [ "$cod" = 4 ]; then
    echo "pg_cron: las tareas se quedan pausadas porque la base no cuadra con el inventario (así no corren sobre esos datos). No las actives: mándale a Claude esta salida."
  elif node "$INVENTARIO" activar "$DIR/manifiesto.json" >"$T/activar.sql" 2>"$T/err" \
      && q --single-transaction -f "$T/activar.sql" >"$T/activar.txt" 2>>"$T/err"; then
    cat "$T/activar.txt"
  else
    grep -E 'ERROR|inventario\.mjs' "$T/err" | head -3 >&2 || true
    echo "pg_cron: no pude volver a activar las tareas: siguen pausadas (la base sí cuadra con el inventario). No las actives a mano: mándale a Claude esta salida."
  fi
  echo
  node "$INVENTARIO" vault "$DIR/manifiesto.json" \
    || echo "Vault: no pude leer los nombres del inventario; mira docs/runbooks/respaldo.md («Después de restaurar»)."
fi
exit "$cod"
