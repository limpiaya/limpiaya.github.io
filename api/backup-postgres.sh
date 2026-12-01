#!/bin/sh
set -eu
umask 077

mkdir -p /backups
chmod 700 /backups

while true; do
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  partial="/backups/limpiaya-${stamp}.dump.partial"
  encrypted="/backups/limpiaya-${stamp}.age.partial"
  final="/backups/limpiaya-${stamp}.dump.age"
  if pg_dump --no-password --format=custom --no-owner --no-acl --file="$partial"; then
    if age --recipient "$BACKUP_AGE_RECIPIENT" --output "$encrypted" "$partial"; then
      chmod 600 "$encrypted"
      mv "$encrypted" "$final"
      rm -f "$partial"
      find /backups -type f -name 'limpiaya-*.dump.age' -mtime +30 -delete
    else
      rm -f "$partial" "$encrypted"
      echo "No se pudo cifrar el respaldo de Limpiaya" >&2
    fi
  else
    rm -f "$partial" "$encrypted"
    echo "No se pudo crear el respaldo de Limpiaya" >&2
  fi
  sleep 86400
done
