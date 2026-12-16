# Eigenstaendiges Image fuer den Dauerbetrieb (z.B. unRaid).
# Enthaelt keine Zugangsdaten - diese kommen zur Laufzeit aus Umgebungsvariablen (.env bzw. Template-Variablen).
# Build-Kontext: .dockerignore (Positivliste: nur package*.json, server, public).
FROM mirror.gcr.io/library/node:22-alpine

# Vorgesehenes Ziel (Konto aus den AppFactory-Einstellungen, Repository-Name = Projekt-Slug); bei anderem Ziel anpassen.
LABEL org.opencontainers.image.source="https://github.com/homelab-solutions/homelab-dashboard"

WORKDIR /app

# Reproduzierbar: Lockfile ist Pflicht (npm ci), nur Laufzeit-Abhaengigkeiten
COPY package.json package-lock.json ./
RUN apk add --no-cache su-exec && npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

# Anwendungscode
COPY server ./server
COPY public ./public
COPY --chmod=755 docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

ENV NODE_ENV=production \
    PORT=3002 \
    HOST=0.0.0.0 \
    DATA_DIR=/app/data \
    PUID=99 \
    PGID=100

# Die Anwendung schreibt ausschliesslich unter DATA_DIR (Datei-Storage dashboard.json, Session-Secret, temporaere Dateien dort).
# Der Container startet als root, das Entrypoint-Skript uebergibt DATA_DIR an PUID:PGID (Standard 99:100 = Unraid nobody:users)
# und startet die Anwendung dann mit diesen IDs (su-exec), nie als root. So funktioniert jedes eingehaengte Host-Verzeichnis.
RUN mkdir -p /app/data
VOLUME ["/app/data"]

EXPOSE 3002

# Unauthentifizierter Health-Endpunkt der Anwendung (liefert nur ok, Storage-Modus, Version, Laufzeit)
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3002)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "server/index.js"]
