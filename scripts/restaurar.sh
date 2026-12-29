#!/usr/bin/env bash
# Restaura una copia en una base VACÍA (nunca encima de la que está en uso).
#   DATABASE_URL_DESTINO=… CLAVE_RESPALDO=… scripts/restaurar.sh respaldos/mdc-….dump.enc
# Los usuarios mdc_app y mdc_sistema deben existir en el servidor: si es nuevo, créalos antes (docs/DESPLIEGUE.md).
set -euo pipefail
: "${DATABASE_URL_DESTINO:?}" "${CLAVE_RESPALDO:?}" "${1:?indica el archivo}"
N=$(psql "$DATABASE_URL_DESTINO" -Atc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'")
[ "$N" = 0 ] || { echo "La base de destino no está vacía ($N tablas). No se restauró nada." >&2; exit 1; }
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:CLAVE_RESPALDO -in "$1" | pg_restore --exit-on-error --no-owner --dbname="$DATABASE_URL_DESTINO"
echo "Restauración terminada."
