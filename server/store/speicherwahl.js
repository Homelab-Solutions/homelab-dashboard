'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * Gespeicherte Wahl des Datenspeichers (data/storage.json).
 * Das DB-Passwort liegt AES-256-GCM verschluesselt darin; der Schluessel wird
 * aus dem Session-Secret abgeleitet (liegt bereits in data/ bzw. der .env).
 * Klartext-Passwoerter werden nie geschrieben und nie ausgeliefert.
 */

const DATEI = 'storage.json';
const MODI = ['auto', 'mysql', 'file'];

function schluessel(secret) {
  return crypto.createHash('sha256').update(`storage:${secret}`).digest();
}

function verschluessle(text, secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', schluessel(secret), iv);
  const data = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  return {
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  };
}

function entschluessle(obj, secret) {
  if (!obj || !obj.iv || !obj.tag || !obj.data) return '';
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    schluessel(secret),
    Buffer.from(obj.iv, 'base64'),
    { authTagLength: 16 }
  );
  decipher.setAuthTag(Buffer.from(obj.tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(obj.data, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

/** Liest die Datei roh (Passwort bleibt verschluesselt). null, wenn es keine gibt. */
function lese(dataDir) {
  try {
    const wahl = JSON.parse(fs.readFileSync(path.join(dataDir, DATEI), 'utf8'));
    return MODI.includes(wahl.mode) ? wahl : null;
  } catch {
    return null;
  }
}

function schreibe(dataDir, wahl) {
  if (!MODI.includes(wahl.mode)) throw new Error('Unbekannter Speichermodus');
  const ziel = path.join(dataDir, DATEI);
  const tmp = `${ziel}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(wahl, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, ziel);
}

module.exports = { DATEI, MODI, verschluessle, entschluessle, lese, schreibe };
