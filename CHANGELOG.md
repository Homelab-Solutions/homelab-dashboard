# Changelog

## 1.3.3 – 2026-12-16
- Behoben: Start unter Unraid scheiterte mit `EACCES … /app/data/session.secret`, weil der Container als uid 1000 lief und der Datenordner (appdata) root gehoerte.
- Neu: Entrypoint uebergibt den Datenordner an `PUID`/`PGID` (Standard 99:100 = Unraid `nobody:users`) und startet die Anwendung mit diesen IDs, nicht als root. Template um `PUID`/`PGID` (erweiterte Ansicht) ergaenzt.

## 1.3.2
- Adressen auf das Konto `homelab-solutions` umgestellt.
