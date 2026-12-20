'use strict';
// Notfall: setzt das Passwort eines Kontos neu; beim naechsten Anmelden muss ein eigenes gewaehlt werden.
// Aufruf im Container:  docker exec -it <Containername> node server/passwort-zuruecksetzen.js <benutzername> "<neues Passwort>" [--2fa-aus]
// Mit --2fa-aus wird zusaetzlich die Zwei-Faktor-Anmeldung des Kontos ausgeschaltet (z. B. Handy verloren).
const { initStore } = require('./store');
const zf = require('./zweiFaktor');
const fs = require('fs');
const path = require('path');
const config = require('./config');

// "docker exec" laeuft als root: neu geschriebene Dateien gehoeren sonst root und
// sind fuer die Anwendung (PUID:PGID) nicht mehr lesbar. Daher Eigentuemer angleichen.
function eigentuemerAngleichen() {
  if (typeof process.getuid !== 'function' || process.getuid() !== 0) return;
  const { uid, gid } = fs.statSync(config.dataDir);
  for (const name of fs.readdirSync(config.dataDir)) {
    try { fs.lchownSync(path.join(config.dataDir, name), uid, gid); } catch { /* ignorieren */ }
  }
}
const auth = require('./auth');
const { checkPassword } = require('./validate');

(async () => {
  const args = process.argv.slice(2);
  const tfaAus = args.includes('--2fa-aus');
  const [name, neu] = args.filter((a) => a !== '--2fa-aus');
  if (!name || !neu) throw new Error('Aufruf: node server/passwort-zuruecksetzen.js <benutzername> "<neues Passwort>" [--2fa-aus]');
  const pw = checkPassword(neu);
  const store = await initStore();
  const user = await store.getUserByUsername(String(name).toLowerCase());
  if (!user) throw new Error('Benutzer nicht gefunden.');
  await store.updateUser(user.id, { password_hash: auth.hashPassword(pw), must_change_password: 1, token_version: (user.token_version || 0) + 1 });
  if (tfaAus) zf.ausschalten(user.id);
  await store.close();
  eigentuemerAngleichen();
  console.log('Passwort gesetzt (Wechsel beim naechsten Anmelden erforderlich).' + (tfaAus ? ' 2FA ausgeschaltet.' : ''));
  console.log('Jetzt den Container neu starten (docker restart <Containername>), erst dann gilt das neue Passwort.');
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
