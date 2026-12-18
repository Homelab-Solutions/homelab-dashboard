# Changelog

## 1.5.1 - 2026-12-18

- Sicherheit: `qs` auf 6.17.2 angehoben (bekannte Schwachstelle GHSA-6pq8-jhm2-2vcw in der von Express 4 mitgelieferten Version 6.16.0) per `overrides`.
- Basis-Image im Dockerfile auf Node 26 (LTS) umgestellt (vorher Node 22); der Container startet mit dem neuen Image und meldet Version 1.5.1 auf `/api/health`.

## 1.5.0 - 2026-12-18

- Neu: Zwei-Faktor-Anmeldung (2FA) mit Authenticator-App (TOTP), QR-Code und einmaligen Wiederherstellungscodes; der Administrator kann 2FA für alle verlangen und bei einzelnen Benutzern zurücksetzen.
- „Passwort vergessen?“ auf der Anmeldeseite mit Anleitung; Notfall-Werkzeug im Container (`node server/passwort-zuruecksetzen.js`).
- Sicherheit: veraltete Abhängigkeiten aktualisiert, AES-GCM-Entschlüsselung mit fester Tag-Länge.

## 1.4.0 - 2026-12-17

- Neu: Datenspeicher kann im Dashboard von Datei auf MariaDB umgestellt werden (und zurück), per Verbindungsdaten. Die Verbindung wird vorher geprüft; der Datenbestand wird kopiert und die Anzahl der Datensätze verglichen, erst danach wird die Wahl gespeichert. `dashboard.json` bleibt als Sicherung erhalten.
- Die Wahl liegt in `data/storage.json`; das Passwort ist darin verschlüsselt. Umgebungsvariablen (`STORAGE`, `DB_*`) haben Vorrang und sperren die Umstellung.
- Wirksam nach einem Neustart des Containers.
- Neu: Seite 'Datenspeicher' (nur Administrator) mit Verbindungsprüfung und Umstellung.
- API (nur Administrator): `GET /api/storage`, `POST /api/storage/test`, `POST /api/storage/umstellen`.

## 1.3.6 - 2026-12-16

- Support-Adresse info@mildenberger.ms in der README ergänzt.

## 1.3.5 - 2026-12-16

- Image-Bau: Basis-Image kommt aus dem Spiegel mirror.gcr.io, weil die Anmeldung bei Docker Hub auf GitHub scheiterte.

## 1.3.4 – 2026-12-16
- Erste Anmeldung sofort erkennbar: Standard-Zugang **admin / admin** (ohne `ADMIN_PASSWORD`). Die Anmeldeseite zeigt ihn an und fuellt den Benutzernamen vor, solange das Startpasswort gilt; danach verschwindet der Hinweis. Das Containerlog nennt Benutzer und Standardpasswort. Der Passwortwechsel nach der ersten Anmeldung bleibt Pflicht.
- Ein gesetztes `ADMIN_PASSWORD` wird nie angezeigt oder protokolliert.
- Unraid-Template: Variablen `ADMIN_USER` und `ADMIN_PASSWORD` (leer = admin), Hinweis in der Beschreibung.

## 1.3.3 – 2026-12-16
- Behoben: Start unter Unraid scheiterte mit `EACCES … /app/data/session.secret`, weil der Container als uid 1000 lief und der Datenordner (appdata) root gehoerte.
- Neu: Entrypoint uebergibt den Datenordner an `PUID`/`PGID` (Standard 99:100 = Unraid `nobody:users`) und startet die Anwendung mit diesen IDs, nicht als root. Template um `PUID`/`PGID` (erweiterte Ansicht) ergaenzt.

## 1.3.2
- Adressen auf das Konto `homelab-solutions` umgestellt.
