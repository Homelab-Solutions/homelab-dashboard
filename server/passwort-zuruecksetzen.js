'use strict';
// Notfall: setzt das Passwort eines Kontos neu; beim naechsten Anmelden muss ein eigenes gewaehlt werden.
// Aufruf im Container:  docker exec -it <Containername> node server/passwort-zuruecksetzen.js <benutzername> "<neues Passwort>"
const { initStore } = require('./store');
const auth = require('./auth');
const { checkPassword } = require('./validate');

(async () => {
  const [name, neu] = [process.argv[2], process.argv[3]];
  if (!name || !neu) throw new Error('Aufruf: node server/passwort-zuruecksetzen.js <benutzername> "<neues Passwort>"');
  const pw = checkPassword(neu);
  const store = await initStore();
  const user = await store.getUserByUsername(name);
  if (!user) throw new Error('Benutzer nicht gefunden.');
  await store.updateUser(user.id, { password_hash: auth.hashPassword(pw), must_change_password: 1, token_version: (user.token_version || 0) + 1 });
  console.log('Passwort gesetzt (Wechsel beim naechsten Anmelden erforderlich).');
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
