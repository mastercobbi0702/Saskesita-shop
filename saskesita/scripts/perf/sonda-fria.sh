#!/usr/bin/env bash
# Sonda en frío (Sección 6 · E1). Una petición GET por ruta, con conexión nueva,
# y una línea TSV por respuesta:
#   fecha_utc  ruta  http  ttfb_s  total_s  proxy(si/no)  x-vercel-id
# «proxy=si» cuando la respuesta trae x-request-id (solo lo pone src/proxy.ts).
# Uso: scripts/perf/sonda-fria.sh <ruta> [ruta…] >> sonda-fria.tsv
set -euo pipefail
BASE="${PERF_BASE:-https://saskesitashop.com.mx}"
[ "$#" -gt 0 ] || { echo "Uso: $0 <ruta> [ruta…]" >&2; exit 2; }
for ruta in "$@"; do
  cabeceras="$(mktemp)"
  tiempos="$(curl -sS -o /dev/null -D "$cabeceras" \
    -H 'Accept-Encoding: br, gzip' -A 'Mozilla/5.0 (sonda-fria Saskesita)' \
    --max-time 60 -w '%{http_code}\t%{time_starttransfer}\t%{time_total}' \
    "$BASE$ruta" || true)"  # si falla (p. ej. tiempo agotado), -w ya imprimió 000
  proxy=no
  grep -qi '^x-request-id:' "$cabeceras" && proxy=si
  # `|| true`: sin x-vercel-id (en local o si falló) grep no encuentra nada y,
  # con pipefail, set -e cortaría el script en silencio.
  vercel_id="$(grep -i '^x-vercel-id:' "$cabeceras" | tr -d '\r' | awk '{print $2}' || true)"
  printf '%s\t%s\t%s\t%s\t%s\n' "$(date -u +%FT%TZ)" "$ruta" "$tiempos" "$proxy" "${vercel_id:-—}"
  rm -f "$cabeceras"
done
