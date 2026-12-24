#!/usr/bin/env bash
# Respaldo (Parte 3) · una Supabase local DESECHABLE y vacía para restaurar un respaldo y revisarlo.
#   bash scripts/respaldo/pila-temporal.sh levantar DIR
#   bash scripts/respaldo/pila-temporal.sh bajar DIR
# project_id «saskesita-restaurar», puertos 54340–54349 (pila-restaurar.toml), sin migraciones ni
# semilla. Nunca toca la pila de trabajo (54331–54334) ni la de otro proyecto (54321/54322,
# 55321/55322): «bajar» solo detiene saskesita-restaurar (nunca --all) y borra sus datos.
# «levantar» deja DIR/pila.env (permisos 600) con RESTAURAR_URL, RESTAURAR_KEY y PGHOST, PGPORT,
# PGUSER, PGPASSWORD, PGDATABASE y PGSSLMODE de su base. Salidas: 0 bien; 1 error.
# La CLI (3.5.0) toma SUPABASE_PROJECT_ID antes que el config.toml: con esa variable puesta, «bajar»
# apagaría y borraría OTRA pila. Por eso se borra al empezar y «bajar» nombra su project_id.
set -euo pipefail
unset SUPABASE_PROJECT_ID
ORDEN=${1:-}; DIR=${2:-}
AQUI=$(cd "$(dirname "$0")" && pwd)
PROYECTO_PILA="saskesita-restaurar"
falla() { echo "pila-temporal: $1" >&2; exit 1; }
[ -n "$DIR" ] || falla "uso: pila-temporal.sh levantar|bajar DIR"
ocupado() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
case "$ORDEN" in
  levantar)
    for p in 54341 54342; do
      if ocupado "$p"; then
        falla "el puerto ${p} ya está ocupado: ¿quedó prendida otra pila de restauración? Bájala con: bash ${AQUI}/pila-temporal.sh bajar <su carpeta>"
      fi
    done
    mkdir -p "$DIR/supabase"
    cp "$AQUI/pila-restaurar.toml" "$DIR/supabase/config.toml"
    supabase start --workdir "$DIR" -x realtime,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor \
      >"$DIR/levantar.log" 2>&1 || { tail -5 "$DIR/levantar.log" >&2; falla "supabase start no pudo levantar la pila temporal."; }
    ENV=$(supabase status --workdir "$DIR" -o env 2>/dev/null) || falla "supabase status no respondió."
    URL=$(printf '%s\n' "$ENV" | sed -n 's/^API_URL="\(.*\)"$/\1/p')
    KEY=$(printf '%s\n' "$ENV" | sed -n 's/^SERVICE_ROLE_KEY="\(.*\)"$/\1/p')
    [ -n "$URL" ] && [ -n "$KEY" ] || falla "no encontré la URL o la clave de la pila temporal."
    [ "$URL" = "http://127.0.0.1:54341" ] || falla "la pila temporal quedó en otra dirección."
    if [ "${GITHUB_ACTIONS:-}" = true ]; then echo "::add-mask::${KEY}"; fi
    umask 077
    {
      echo "RESTAURAR_URL=${URL}"
      echo "RESTAURAR_KEY=${KEY}"
      echo "PGHOST=127.0.0.1"
      echo "PGPORT=54342"
      echo "PGUSER=postgres"
      echo "PGPASSWORD=postgres"
      echo "PGDATABASE=postgres"
      echo "PGSSLMODE=disable"
    } >"$DIR/pila.env"
    echo "Pila temporal lista: API en 54341 y base en 54342 (vacía)."
    ;;
  bajar)
    if [ -f "$DIR/supabase/config.toml" ]; then
      grep -q "^project_id = \"${PROYECTO_PILA}\"$" "$DIR/supabase/config.toml" \
        || falla "${DIR} no es una pila temporal de restauración: no la bajo."
    else
      mkdir -p "$DIR"
    fi
    supabase stop --project-id "$PROYECTO_PILA" --no-backup >"$DIR/bajar.log" 2>&1 \
      || { tail -3 "$DIR/bajar.log" >&2; falla "supabase stop no pudo bajar la pila temporal."; }
    echo "Pila temporal detenida y sus datos borrados."
    ;;
  *) falla "uso: pila-temporal.sh levantar|bajar DIR" ;;
esac
