#!/usr/bin/env bash
# Copia de seguridad cifrada. Requiere pg_dump (misma versión o superior a la del servidor) y openssl.
#   DATABASE_URL_DUENO=… CLAVE_RESPALDO=… scripts/respaldo.sh [carpeta]
# Borra las copias de más de RETENCION_DIAS (30): la política de privacidad promete ese plazo.
set -euo pipefail
: "${DATABASE_URL_DUENO:?}" "${CLAVE_RESPALDO:?}"
D=${1:-respaldos}; mkdir -p "$D"; chmod 700 "$D"; umask 077
F="$D/mdc-$(date -u +%Y%m%dT%H%M%SZ).dump.enc"
trap 'rm -f "$F.parcial"' EXIT
pg_dump --format=custom --dbname="$DATABASE_URL_DUENO" | openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:CLAVE_RESPALDO -out "$F.parcial"
mv "$F.parcial" "$F"
find "$D" -name 'mdc-*.dump.enc' -mtime +"${RETENCION_DIAS:-30}" -delete
echo "Copia creada: $F ($(du -h "$F" | cut -f1))"
