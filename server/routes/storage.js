'use strict';

const express = require('express');
const config = require('./../config');
const auth = require('./../auth');
const speicherwahl = require('./../store/speicherwahl');
const { umziehen } = require('./../store/umzug');
const { HttpError } = require('./../validate');

const ZIEL_MODI = ['mysql', 'file'];

function dbFelder(body) {
  const host = String(body?.host || '').trim();
  const port = Number.parseInt(body?.port, 10) || 3306;
  const user = String(body?.user || '').trim();
  const database = String(body?.database || '').trim() || 'homelab_dashboard_db';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!host || !user) throw new HttpError(400, 'Host und Benutzer sind erforderlich');
  if (!/^[A-Za-z0-9_]+$/.test(database)) {
    throw new HttpError(400, 'Datenbankname: nur Buchstaben, Ziffern und _');
  }
  if (port < 1 || port > 65535) throw new HttpError(400, 'Ungueltiger Port');
  return { host, port, user, database, password };
}

async function pruefeVerbindung(db) {
  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection({
    host: db.host,
    port: db.port,
    user: db.user,
    password: db.password,
    connectTimeout: 6000,
  });
  try {
    const [rows] = await conn.query('SELECT VERSION() AS v');
    return String(rows[0].v);
  } finally {
    await conn.end();
  }
}

function createRouter(store) {
  const router = express.Router();
  router.use(auth.requireAuth);
  router.use(auth.requireAdmin);

  /** Aktueller Stand und festgelegte Wahl (ohne Passwort). */
  router.get('/', (_req, res) => {
    const vorgabe = config.speicherVorgabe;
    res.json({
      aktiv: store.mode,
      gespeichert: vorgabe.gespeichert,
      umgebung: vorgabe.umgebung,
      gesperrt: vorgabe.umgebung.storage || vorgabe.umgebung.db,
    });
  });

  /** Verbindung pruefen - schreibt nichts. */
  router.post('/test', async (req, res, next) => {
    try {
      const db = dbFelder(req.body);
      const version = await pruefeVerbindung(db);
      res.json({ ok: true, version });
    } catch (err) {
      next(err.status ? err : new HttpError(400, `Verbindung fehlgeschlagen: ${err.code || err.message}`));
    }
  });

  /**
   * Umstellen und Daten uebernehmen. Die Quelle bleibt bestehen; die Wahl wird
   * erst nach erfolgreicher Pruefung gespeichert. Wirksam nach Neustart.
   */
  router.post('/umstellen', async (req, res, next) => {
    try {
      const { ziel, bestaetigt } = req.body || {};
      if (bestaetigt !== true) throw new HttpError(400, 'Umstellung nicht bestaetigt');
      if (!ZIEL_MODI.includes(ziel)) throw new HttpError(400, 'Ziel muss mysql oder file sein');

      const vorgabe = config.speicherVorgabe;
      if (vorgabe.umgebung.storage || vorgabe.umgebung.db) {
        throw new HttpError(409, 'Der Speicher ist per Umgebungsvariable festgelegt. Erst die Variablen entfernen.');
      }
      if ((ziel === 'file' && store.mode === 'file') || (ziel === 'mysql' && store.mode === 'mariadb')) {
        throw new HttpError(409, 'Der Speicher ist bereits aktiv.');
      }

      let zielStore;
      let db = null;
      if (ziel === 'mysql') {
        db = dbFelder(req.body);
        const { createStore } = require('./../store/mysql');
        zielStore = await createStore(db);
      } else {
        const { createStore } = require('./../store/file');
        zielStore = createStore();
      }

      let anzahl;
      try {
        anzahl = await umziehen(store, zielStore);
      } finally {
        await zielStore.close();
      }

      const wahl = { mode: ziel === 'mysql' ? 'mysql' : 'file' };
      if (db) {
        wahl.db = {
          host: db.host,
          port: db.port,
          user: db.user,
          database: db.database,
          passwort: speicherwahl.verschluessle(db.password, config.session.secret),
        };
      }
      speicherwahl.schreibe(config.dataDir, wahl);

      res.json({ ok: true, anzahl, neustartNoetig: true });
    } catch (err) {
      next(err.status ? err : new HttpError(500, `Umstellung fehlgeschlagen: ${err.message}`));
    }
  });

  return router;
}

module.exports = { createRouter };
