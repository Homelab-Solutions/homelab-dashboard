# Homelab Dashboard

![Homelab Dashboard](docs/screenshots/titelbild-homelab_dashboard.png)

Startseite für das Heimnetz: alle Dienste als farbige Kacheln auf einer Seite,
mit Suche, Tags, Kategorien und mehreren Benutzern. Läuft als Docker-Container,
speichert in einer Datei oder optional in MariaDB.

## Funktionen

- **Startseite:** Kacheln mit Icon oder Anfangsbuchstabe, eigene Farben,
  Suchleiste (filtert beim Tippen, Enter = Websuche), Tag-Filter, Begrüßung und Uhr.
- **Kategorien** als Reiter (z. B. „Server“, „Zuhause“), je Kategorie eigener
  Hintergrund, Akzentfarbe, Kachelgröße und Anordnung (Raster oder frei per Drag & Drop).
- **Anwendungen:** Lesezeichen anlegen, sortieren, deaktivieren; Icon hochladen,
  per Adresse laden oder automatisch von der Zielseite holen.
- **Designs:** Automatisch, Dunkel, Hell, Graphit und Papier; Akzentfarbe,
  Hintergrundbild mit Weichzeichnen/Abdunkeln. Die Wahl wird je Konto gespeichert.
- **Benutzer:** eigene Lesezeichen und Einstellungen je Konto, Rollen
  Administrator/Benutzer, „Überall abmelden“.
- **Sicherheit:** Erstzugang `admin`/`admin` mit Pflicht zum Passwortwechsel,
  Zwei-Faktor-Anmeldung (Authenticator-App, QR-Code oder Schlüssel, Wiederherstellungscodes),
  Auge-Symbol in Passwortfeldern, Sperre nach Fehlversuchen, Content-Security-Policy.
- **Sicherung:** Vollsicherung und Wiederherstellung als JSON (Administrator),
  Export/Import der eigenen Lesezeichen.
- **Datenspeicher:** Datei (Standard) oder MariaDB; Umstellung in der Oberfläche
  (Administrator → Datenspeicher).
- Responsiv: auf Telefon und Tablet mit Navigationsleiste unten.

**Schutz gegen Suchläufe:** Köderwege, viele unbekannte Adressen oder falsche Anmeldungen sperren fremde Adressen zeitweise; das eigene Netz wird nie gesperrt. Entsperren: Adresse in `entsperren.txt` im Datenordner schreiben oder neu starten. Hinter einem eigenen Proxy wird die Adresse aus `X-Forwarded-For` übernommen (abschalten: `HINTER_PROXY=0`).

## Schnellstart

```bash
cp .env.example .env          # Werte anpassen, DB_* leer lassen = Datei-Speicher
docker compose up -d --build
```

Dann `http://<Server>:3002` öffnen und mit **admin / admin** anmelden. Das
Passwort muss sofort geändert werden; solange der Standard gilt, zeigt die
Anmeldeseite ihn an.

Unraid: Vorlage `templates/homelab-dashboard.xml` (Image
`ghcr.io/homelab-solutions/homelab-dashboard`, Daten unter
`/mnt/user/appdata/homelab-dashboard`).

## Einstellungen (Umgebungsvariablen)

Alle optional. Vorlage: `.env.example`. Geheimnisse nur in der `.env`, nie im Image.

| Variable | Standard | Bedeutung |
|---|---|---|
| `PORT` / `HOST` | `3002` / `0.0.0.0` | Port und Adresse im Container |
| `STORAGE` | gespeicherte Wahl, sonst `auto` | `auto` = MariaDB, bei Fehler Datei; `mysql`; `file` |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | – / `3306` / – / – / `homelab_dashboard_db` | MariaDB-Verbindung (sperrt die Umstellung in der Oberfläche) |
| `ADMIN_USER` / `ADMIN_PASSWORD` | `admin` / `admin` | Erst-Administrator (nur beim ersten Start) |
| `SESSION_SECRET` | wird erzeugt (`data/session.secret`) | Schlüssel für Anmelde-Cookies und 2FA |
| `SESSION_DAYS_LOCAL` / `SESSION_DAYS_REMOTE` | `3650` / `90` | Anmeldedauer aus dem lokalen Netz bzw. von außen |
| `LOCAL_NETWORKS` | private Netze, Tailscale, Loopback | was als „lokal“ gilt |
| `TRUSTED_PROXIES` | leer | Reverse-Proxy-Adressen, deren `X-Forwarded-*` gilt |
| `PUID` / `PGID` | `99` / `100` | Benutzer/Gruppe, mit denen die App läuft und dem `data/` gehört |

Die Icon-Suche darf Adressen im Heimnetz abrufen, aber nicht den Container
selbst (Loopback), Link-lokale Adressen (z. B. Cloud-Metadaten) oder
Multicast. Es werden nur echte Bilder übernommen.

## Betrieb als Container

- **Daten:** alles liegt unter `/app/data` (`dashboard.json`, `2fa.json`,
  `session.secret`, `storage.json`). Der Container startet als root, gibt den
  Ordner an `PUID:PGID` und startet die App ohne Root-Rechte.
- **Status:** `GET /api/health` (ohne Anmeldung) liefert `ok`, Speicherart,
  Version und Laufzeit; der Docker-Healthcheck nutzt ihn.
- **Update:** neues Image ziehen bzw. `docker compose up -d --build`. `.env`
  und `data/` bleiben unverändert, Datenbank-Migrationen laufen beim Start.
  Ein Zurückrollen nach einer Migration ist nicht zugesichert – vorher sichern.
- **Sicherung (Datenordner):** Container stoppen, `data/` kopieren bzw. packen
  (`tar -czf sicherung.tgz -C data .`), Container starten. Mit MariaDB die
  Datenbank zusätzlich mit `mariadb-dump` sichern.
- **Wiederherstellen:** Container stoppen, Inhalt von `data/` durch die
  Sicherung ersetzen (`tar -xzf sicherung.tgz -C data`), Container starten.
  Eigentümer passt der Container selbst an.
- **Sicherung in der Oberfläche:** Einstellungen → Vollsicherung (JSON mit
  Benutzern, Lesezeichen, Einstellungen). Wiederherstellen ersetzt alles und
  meldet ab. Die 2FA-Daten sind darin nicht enthalten: auf einer neuen
  Installation richten Benutzer 2FA neu ein.
- **Passwort vergessen:** Ein Administrator setzt es unter „Benutzer“ neu.
  Notfall für den Administrator:
  `docker exec -it <Container> node server/passwort-zuruecksetzen.js <Benutzer> "<neues Passwort>"`,
  danach `docker restart <Container>`. Mit `--2fa-aus` wird zusätzlich die
  Zwei-Faktor-Anmeldung des Kontos ausgeschaltet. Die App versendet keine E-Mails.

Weitere Compose-Varianten: `docker-compose.unraid.yml` (Unraid-Stack),
`docker-compose.mariadb.yml` (mit eigenem MariaDB-Dienst, spielt
`datenbank.sql` beim ersten Start ein), `docker-compose.appfactory.yml`
(Entwicklungsfassung, nicht für den Betrieb), `docker-compose.yml.bak` (alte
Sicherung der früheren MariaDB-Variante, nicht löschen). Ausführliche
Installation ohne Docker: `INSTALL.md`.

## Bilder

| Ansicht | Beschreibung |
|---|---|
| ![Startseite](docs/screenshots/01-startseite.png) | Startseite mit Icons, Hintergrundbild, Kategorie-Reitern und frei angeordneten Kacheln. |
| ![Anwendungen](docs/screenshots/02-anwendungen.png) | Verwaltung der Lesezeichen mit Kategorie-Zuordnung. |
| ![Einstellungen](docs/screenshots/03-einstellungen.png) | Design, Hintergrundbild, Suche und Anzeigeoptionen. |
| ![Benutzer](docs/screenshots/04-benutzer.png) | Benutzerverwaltung. |
| ![Kategorie](docs/screenshots/05-kategorie.png) | Kategorie mit eigener Akzentfarbe, eigenem Hintergrund und großen Kacheln. |
| ![Kategorie bearbeiten](docs/screenshots/06-kategorie-bearbeiten.png) | Einstellungen einer Kategorie. |
| ![Design Graphit](docs/screenshots/07-design-graphit.png) | Einstellungen im Design „Graphit“ mit der neuen Design-Auswahl. |
| ![Design Papier](docs/screenshots/08-design-papier.png) | Kontoseite im Design „Papier“ mit Auge-Symbol in den Passwortfeldern. |
| ![Telefon](docs/screenshots/09-telefon.png) | Startseite in Telefonbreite. |
| ![Anmeldung](docs/screenshots/00-anmeldung.png) | Anmeldeseite. |

Die Bilder zeigen Demo-Instanzen mit erfundenen Daten und Platzhalter-Adressen.
Die App-Icons in den Bildern 01–06 stammen aus
[dashboard-icons](https://github.com/homarr-labs/dashboard-icons) (Apache-2.0);
Logos und Namen sind Marken ihrer Inhaber.

## Entwicklung

`npm ci && npm start` (Node 22 oder neuer; das Image nutzt Node 26).
Tests: `npm test` (Node-Testrunner, Ordner `tests/`).

## Lizenz

MIT, siehe `LICENSE`.

## English summary

Homelab Dashboard is a start page for your home network: bookmarks as tiles
with search, tags and categories, several users with two-factor login, five
designs, file or MariaDB storage. Runs as a Docker container on port 3002;
first login `admin`/`admin` (must be changed).

## Support

E-Mail: info@mildenberger.ms · Fehler und Wünsche: GitHub-Issues des Projekts.
