#!/bin/sh
# Startet als root, richtet den Datenordner fuer PUID/PGID ein und startet die Anwendung dann ohne Root-Rechte.
# Standard 99:100 = nobody:users (Unraid). Laeuft der Container bereits als Nicht-Root (docker --user), wird nichts geaendert.
set -e
DATA="${DATA_DIR:-/app/data}"
if [ "$(id -u)" = "0" ]; then
  PUID="${PUID:-99}"
  PGID="${PGID:-100}"
  case "$PUID$PGID" in *[!0-9]*) echo "[entrypoint] PUID/PGID muessen Zahlen sein" >&2; exit 1 ;; esac
  mkdir -p "$DATA"
  # Nur anpassen, wenn noetig (spart Zeit bei grossen Ordnern)
  if [ "$(stat -c %u:%g "$DATA")" != "$PUID:$PGID" ] || [ -n "$(find "$DATA" \( ! -user "$PUID" -o ! -group "$PGID" \) -print -quit)" ]; then
    chown -R "$PUID:$PGID" "$DATA"
  fi
  exec su-exec "$PUID:$PGID" "$@"
fi
exec "$@"
