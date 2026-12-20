'use strict';

const express = require('express');
const auth = require('./../auth');
const zf = require('./../zweiFaktor');
const QRCode = require('qrcode');
const config = require('./../config');
const { HttpError, normalizeUsername, checkPassword, str } = require('./../validate');

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    displayName: user.display_name || user.username,
    role: user.role,
    mustChangePassword: Boolean(Number(user.must_change_password)),
    totp: zf.aktiv(user.id),
    tfaCodes: zf.restCodes(user.id),
    require2fa: zf.erzwungen(),
  };
}

function createRouter(store) {
  const router = express.Router();

  /**
   * Erststart-Hinweis fuer die Anmeldeseite: Solange der Erst-Administrator noch das Standardpasswort
   * hat und es aendern muss, werden Benutzername und Standardpasswort angezeigt (stehen ohnehin in der Doku).
   * Wurde ADMIN_PASSWORD gesetzt, wird der Wert nie ausgegeben. Nach dem Wechsel liefert die Route nichts mehr.
   */
  let erststartVorbei = false;
  router.get('/erststart', async (_req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store');
      if (erststartVorbei) return res.json({ aktiv: false });
      const { username, password, ausUmgebung } = config.bootstrapAdmin;
      const user = await store.getUserByUsername(username.toLowerCase());
      if (!user || !Number(user.must_change_password)) {
        if (user) erststartVorbei = true;
        return res.json({ aktiv: false });
      }
      if (ausUmgebung) return res.json({ aktiv: true, benutzer: user.username, ausUmgebung: true });
      if (!auth.verifyPassword(password, user.password_hash)) {
        erststartVorbei = true;
        return res.json({ aktiv: false });
      }
      return res.json({ aktiv: true, benutzer: user.username, passwort: password });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', (req, res) => {
    res.json({ user: publicUser(req.user) });
  });

  router.post('/login', async (req, res, next) => {
    try {
      const username = str(req.body && req.body.username, 32).toLowerCase();
      const password = str(req.body && req.body.password, 200);
      const key = `${req.clientIp}|${username}`;
      const ipKey = `ip:${req.clientIp}`;

      const throttle = auth.loginThrottle(ipKey).blocked ? auth.loginThrottle(ipKey) : auth.loginThrottle(key);
      if (throttle.blocked) {
        throw new HttpError(
          429,
          `Zu viele Fehlversuche. Bitte in ${throttle.retryInSec} Sekunden erneut versuchen.`
        );
      }
      if (!username || !password) {
        throw new HttpError(400, 'Benutzername und Passwort sind erforderlich.');
      }

      const user = await store.getUserByUsername(username);
      if (!user || !auth.verifyPassword(password, user.password_hash)) {
        auth.registerFailure(key);
        auth.registerFailure(ipKey);
        throw new HttpError(401, 'Benutzername oder Passwort ist falsch.');
      }

      auth.clearFailures(key);
      if (zf.aktiv(user.id)) return res.json({ needs2fa: true, ticket: zf.ticket(user.id) });
      await store.touchLogin(user.id);
      auth.setSessionCookie(req, res, user, auth.sessionTtlForRequest(req));
      res.json({ user: publicUser(user) });
    } catch (err) {
      next(err);
    }
  });

  /** Zweiter Schritt der Anmeldung: Ticket aus dem Passwort-Schritt + Code oder Wiederherstellungscode. */
  router.post('/login/2fa', async (req, res, next) => {
    try {
      const userId = zf.leseTicket(req.body && req.body.ticket);
      if (userId === null) throw new HttpError(401, 'Die Anmeldung ist abgelaufen. Bitte erneut anmelden.');
      const key = `${req.clientIp}|2fa|${userId}`;
      const throttle = auth.loginThrottle(key);
      if (throttle.blocked) throw new HttpError(429, `Zu viele Fehlversuche. Bitte in ${throttle.retryInSec} Sekunden erneut versuchen.`);
      const user = await store.getUserById(userId);
      if (!user || !zf.pruefe(userId, req.body && req.body.code)) {
        auth.registerFailure(key);
        throw new HttpError(401, 'Der Code stimmt nicht.');
      }
      auth.clearFailures(key);
      await store.touchLogin(user.id);
      auth.setSessionCookie(req, res, user, auth.sessionTtlForRequest(req));
      res.json({ user: publicUser(user) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/2fa/start', auth.requireAuth, async (req, res, next) => {
    try {
      if (zf.aktiv(req.user.id)) throw new HttpError(409, '2FA ist schon aktiv.');
      const geheimnis = zf.totp.neuesGeheimnis();
      const qr = await QRCode.toDataURL(zf.totp.otpauthUri(geheimnis, req.user.username, 'Homelab Dashboard'), { margin: 1, width: 220 });
      // Das Geheimnis wird signiert zurueckgegeben, nicht gespeichert (erst die Bestaetigung aktiviert es)
      res.json({ geheimnis, qr, setup: zf.ticket(`s:${geheimnis}`) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/2fa/activate', auth.requireAuth, (req, res, next) => {
    try {
      const geheimnis = String((req.body && req.body.geheimnis) || '');
      const gueltig = zf.leseTicket(req.body && req.body.setup) === `s:${geheimnis}`;
      if (!gueltig) throw new HttpError(400, 'Bitte die Einrichtung neu starten.');
      const codes = zf.aktiviere(req.user.id, geheimnis, req.body.code);
      if (!codes) throw new HttpError(400, 'Der Code stimmt nicht.');
      res.json({ codes });
    } catch (err) {
      next(err);
    }
  });

  router.post('/2fa/disable', auth.requireAuth, (req, res, next) => {
    try {
      if (zf.erzwungen()) throw new HttpError(409, 'Der Administrator verlangt 2FA. Sie kann nicht ausgeschaltet werden.');
      if (!zf.aktiv(req.user.id)) throw new HttpError(409, '2FA ist nicht aktiv.');
      const key = `${req.clientIp}|2fa-aus|${req.user.id}`;
      const throttle = auth.loginThrottle(key);
      if (throttle.blocked) throw new HttpError(429, `Zu viele Fehlversuche. Bitte in ${throttle.retryInSec} Sekunden erneut versuchen.`);
      const pw = str(req.body && req.body.password, 200);
      if (!auth.verifyPassword(pw, req.user.password_hash) || !zf.pruefe(req.user.id, req.body.code)) {
        auth.registerFailure(key);
        throw new HttpError(403, 'Passwort oder Code stimmt nicht.');
      }
      auth.clearFailures(key);
      zf.ausschalten(req.user.id);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  /** Neue Wiederherstellungscodes (Passwort + aktueller Code); die alten werden ungueltig. */
  router.post('/2fa/codes', auth.requireAuth, (req, res, next) => {
    try {
      if (!zf.aktiv(req.user.id)) throw new HttpError(409, '2FA ist nicht aktiv.');
      const key = `${req.clientIp}|2fa-codes|${req.user.id}`;
      const throttle = auth.loginThrottle(key);
      if (throttle.blocked) throw new HttpError(429, `Zu viele Fehlversuche. Bitte in ${throttle.retryInSec} Sekunden erneut versuchen.`);
      const pw = str(req.body && req.body.password, 200);
      if (!auth.verifyPassword(pw, req.user.password_hash) || !zf.pruefe(req.user.id, req.body && req.body.code)) {
        auth.registerFailure(key);
        throw new HttpError(403, 'Passwort oder Code stimmt nicht.');
      }
      auth.clearFailures(key);
      res.json({ codes: zf.neueCodes(req.user.id) });
    } catch (err) {
      next(err);
    }
  });

  /** Administrator: 2FA fuer alle verlangen oder nicht. */
  router.put('/2fa/pflicht', auth.requireAdmin, (req, res) => {
    zf.setzeErzwungen(!!(req.body && req.body.an));
    res.json({ require2fa: zf.erzwungen() });
  });

  router.post('/logout', (req, res) => {
    auth.clearSessionCookie(res);
    res.json({ ok: true });
  });

  /** Eigenes Passwort aendern (auch fuer den erzwungenen Wechsel). */
  router.post('/password', auth.requireAuth, async (req, res, next) => {
    try {
      const current = str(req.body && req.body.currentPassword, 200);
      const next_ = checkPassword(req.body && req.body.newPassword);
      if (!auth.verifyPassword(current, req.user.password_hash)) {
        throw new HttpError(401, 'Das aktuelle Passwort ist falsch.');
      }
      const updated = await store.updateUser(req.user.id, {
        password_hash: auth.hashPassword(next_),
        must_change_password: 0,
        token_version: (req.user.token_version || 0) + 1,
      });
      // Eigene Session bleibt gueltig (neues Cookie mit neuer Token-Version),
      // alle anderen Sitzungen werden durch den Versionssprung ungueltig.
      auth.setSessionCookie(req, res, updated, req.sessionData.ttl);
      res.json({ user: publicUser(updated) });
    } catch (err) {
      next(err);
    }
  });

  /** Alle anderen Sitzungen dieses Kontos beenden ("Ueberall abmelden"). */
  router.post('/logout-all', auth.requireAuth, async (req, res, next) => {
    try {
      const updated = await store.updateUser(req.user.id, {
        token_version: (req.user.token_version || 0) + 1,
      });
      auth.setSessionCookie(req, res, updated, req.sessionData.ttl);
      res.json({ user: publicUser(updated) });
    } catch (err) {
      next(err);
    }
  });

  /** Eigenen Anzeigenamen aendern. */
  router.post('/profile', auth.requireAuth, async (req, res, next) => {
    try {
      const displayName = str(req.body && req.body.displayName, 64);
      if (!displayName) throw new HttpError(400, 'Der Anzeigename darf nicht leer sein.');
      const updated = await store.updateUser(req.user.id, { display_name: displayName });
      res.json({ user: publicUser(updated) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createRouter, publicUser, normalizeUsername };
