#!/usr/bin/env bash
# Respaldo diario (Parte 3) · arma y cifra el paquete de la base.
#   BACKUP_PASS=… bash scripts/respaldo/armar-paquete.sh CARPETA AAAA-MM-DD-HHMM
# CARPETA trae roles.sql, schema.sql, extras.sql, data.sql y archivos.json (y, si hay,
# ultima-migracion.txt). Deja:
#   paquete.tar.gz.gpg    roles, esquema, extras, datos e inventario, cifrados (GPG AES256)
#   manifiesto.json.gpg   el inventario cifrado (va a indices/ para la limpieza)
#   manifiesto.json       el inventario en claro (para comprobar; la carpeta es temporal)
# y borra los .sql y el tar.gz en claro, también si algo falla. La frase va por la entrada de
# gpg, nunca como argumento. Solo imprime cifras. LIMITE_BYTES cambia el tope (45 MiB).
# Salidas: 0 bien; 1 error.
set -euo pipefail
DIR=${1:-}; NOMBRE=${2:-}
falla() { echo "armar-paquete: $1" >&2; exit 1; }
[ -n "$DIR" ] && [ -n "$NOMBRE" ] || falla "uso: armar-paquete.sh CARPETA AAAA-MM-DD-HHMM"
[ -d "$DIR" ] || falla "no existe la carpeta."
AQUI=$(cd "$(dirname "$0")" && pwd)
LIMITE=${LIMITE_BYTES:-47185920}
limpiar() { rm -f "$DIR/paquete.tar.gz" "$DIR/roles.sql" "$DIR/schema.sql" "$DIR/extras.sql" "$DIR/data.sql"; }
trap limpiar EXIT
case $LIMITE in ''|*[!0-9]*) falla "LIMITE_BYTES no es un número de bytes." ;; esac
[ -n "${BACKUP_PASS:-}" ] || falla "falta BACKUP_PASS (la frase para cifrar)."
[ ${#BACKUP_PASS} -ge 12 ] || falla "BACKUP_PASS tiene menos de 12 caracteres."
command -v gpg >/dev/null || falla "no encuentro gpg."
for f in roles.sql schema.sql extras.sql data.sql archivos.json; do
  [ -f "$DIR/$f" ] || falla "falta $f en la carpeta."
done
peso() { wc -c <"$1" | tr -d ' '; }
[ "$(peso "$DIR/data.sql")" -gt 2048 ] || falla "data.sql pesa 2 KB o menos: el respaldo no trae datos."
node "$AQUI/inventario.mjs" armar "$DIR" "$NOMBRE" || falla "no pude armar el inventario."
tar czf "$DIR/paquete.tar.gz" -C "$DIR" roles.sql schema.sql extras.sql data.sql manifiesto.json
cifrar() {   # cifrar ENTRADA SALIDA
  printf '%s' "$BACKUP_PASS" | gpg --batch --yes --quiet --no-symkey-cache --pinentry-mode loopback \
    --passphrase-fd 0 --symmetric --cipher-algo AES256 -o "$2" "$1"
}
cifrar "$DIR/paquete.tar.gz" "$DIR/paquete.tar.gz.gpg" || falla "gpg no pudo cifrar el paquete."
cifrar "$DIR/manifiesto.json" "$DIR/manifiesto.json.gpg" || falla "gpg no pudo cifrar el inventario."
lista=$(printf '%s' "$BACKUP_PASS" | gpg --batch --quiet --no-symkey-cache --pinentry-mode loopback --passphrase-fd 0 \
  -d "$DIR/paquete.tar.gz.gpg" | tar tzf - | sort | tr '\n' ' ') || falla "el paquete cifrado no se pudo abrir de prueba."
[ "$lista" = "data.sql extras.sql manifiesto.json roles.sql schema.sql " ] || falla "el paquete cifrado no trae lo esperado."
bytes=$(peso "$DIR/paquete.tar.gz.gpg")
if [ "$bytes" -gt "$LIMITE" ]; then
  rm -f "$DIR/paquete.tar.gz.gpg" "$DIR/manifiesto.json.gpg"
  falla "el paquete cifrado pesa ${bytes} bytes y pasa del tope de ${LIMITE} bytes (45 MiB; el plan gratis acepta hasta 50 MB por archivo). Hay que partirlo: avísale a Claude."
fi
echo "Paquete ${NOMBRE}: ${bytes} bytes cifrados (índice: $(peso "$DIR/manifiesto.json.gpg") bytes)."
