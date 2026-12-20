'use strict';
// 2FA (TOTP) je Benutzer. Daten liegen unabhaengig vom Speicher (Datei/MariaDB) in data/2fa.json (Modus 600);
// das Geheimnis ist mit einem aus dem Sitzungsgeheimnis abgeleiteten Schluessel verschluesselt.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const totp = require('./totp');

const DATEI = path.join(config.dataDir || path.join(__dirname, '..', 'data'), '2fa.json');
const key = () => crypto.createHash('sha256').update(String(config.session.secret) + 'totp-v1').digest();

let daten = null;
function lade() {
  if (daten) return daten;
  try { daten = JSON.parse(fs.readFileSync(DATEI, 'utf8')); } catch { daten = {}; }
  if (!daten.users || typeof daten.users !== 'object') daten.users = {};
  return daten;
}
function speichere() {
  fs.mkdirSync(path.dirname(DATEI), { recursive: true });
  const tmp = `${DATEI}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(daten), { mode: 0o600 });
  fs.renameSync(tmp, DATEI);
}

function enc(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString('base64')).join(':');
}
function dec(payload) {
  const [iv, tag, data] = String(payload || '').split(':').map((x) => Buffer.from(x || '', 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', key(), iv, { authTagLength: 16 });
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString('utf8');
}

const aktiv = (userId) => !!lade().users[userId];
const erzwungen = () => !!lade().require;
function setzeErzwungen(an) { lade().require = !!an; speichere(); }

function pruefe(userId, eingabe) {
  const u = lade().users[userId];
  if (!u) return false;
  const text = String(eingabe || '').trim();
  let geheimnis;
  try { geheimnis = dec(u.secretEnc); } catch { return false; }
  const z = totp.pruefeCode(geheimnis, text, u.counter || 0);
  if (z !== null) { u.counter = z; speichere(); return true; }
  const rest = totp.verbrauche(u.recovery || [], text);
  if (rest) { u.recovery = rest; speichere(); return true; }
  return false;
}

function aktiviere(userId, geheimnis, code) {
  const z = totp.pruefeCode(geheimnis, code);
  if (z === null) return null;
  const r = totp.neueWiederherstellungscodes();
  lade().users[userId] = { secretEnc: enc(geheimnis), counter: z, recovery: r.hashes };
  speichere();
  return r.klar;
}

/** Ersetzt die Wiederherstellungscodes; liefert die neuen Codes im Klartext (nur einmal). */
function neueCodes(userId) {
  const u = lade().users[userId];
  if (!u) return null;
  const r = totp.neueWiederherstellungscodes();
  u.recovery = r.hashes;
  speichere();
  return r.klar;
}

const restCodes = (userId) => {
  const u = lade().users[userId];
  return u ? (u.recovery || []).length : 0;
};

function ausschalten(userId) { lade(); delete daten.users[userId]; speichere(); }

// Ticket zwischen Passwort- und Code-Schritt (5 min, signiert)
const sig = (body) => crypto.createHmac('sha256', config.session.secret).update(`2fa:${body}`).digest('base64url');
function ticket(userId) {
  const body = Buffer.from(JSON.stringify({ u: userId, e: Date.now() + 5 * 60 * 1000 })).toString('base64url');
  return `${body}.${sig(body)}`;
}
function leseTicket(t) {
  const [body, s] = String(t || '').split('.');
  if (!body || !s) return null;
  const a = Buffer.from(sig(body)); const b = Buffer.from(s);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { const d = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); return d.e > Date.now() ? d.u : null; } catch { return null; }
}

module.exports = { totp, neueCodes, restCodes, aktiv, erzwungen, setzeErzwungen, pruefe, aktiviere, ausschalten, ticket, leseTicket };
