'use strict';

const express = require('express');
const auth = require('./../auth');
const config = require('./../config');
const { HttpError, normalizeSettings } = require('./../validate');

/** Obergrenze fuer die gespeicherten Einstellungen eines Benutzers (Bilder
 *  liegen als Data-URL darin; MariaDB max_allowed_packet ist oft 16 MB). */
const MAX_SETTINGS_BYTES = 12 * 1024 * 1024;
const { DEFAULT_SETTINGS, SEARCH_ENGINES, TILE_COLORS } = require('./../defaults');

function createRouter(store) {
  const router = express.Router();
  router.use(auth.requireAuth);

  router.get('/', async (req, res, next) => {
    try {
      const settings = await store.getSettings(req.user.id);
      res.json({
        settings,
        defaults: DEFAULT_SETTINGS,
        searchEngines: SEARCH_ENGINES,
        tileColors: TILE_COLORS,
        version: config.version,
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/', async (req, res, next) => {
    try {
      const current = await store.getSettings(req.user.id);
      const merged = normalizeSettings({ ...current, ...(req.body || {}) });
      if (Buffer.byteLength(JSON.stringify(merged), 'utf8') > MAX_SETTINGS_BYTES) {
        throw new HttpError(
          413,
          'Die Einstellungen sind zu gross - bitte Hintergrundbilder verkleinern oder entfernen.'
        );
      }
      await store.saveSettings(req.user.id, merged);
      res.json({ settings: merged });
    } catch (err) {
      next(err);
    }
  });

  router.post('/reset', async (req, res, next) => {
    try {
      // Kategorien und Zuordnungen sind Inhalte, keine Darstellung - sie bleiben.
      const current = await store.getSettings(req.user.id);
      const fresh = {
        ...DEFAULT_SETTINGS,
        categories: current.categories || [],
        categoryOf: current.categoryOf || {},
        showAllCategory: current.showAllCategory !== false,
      };
      await store.saveSettings(req.user.id, fresh);
      res.json({ settings: fresh });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createRouter };
