'use strict';

const http = require('http');
const https = require('https');
const net = require('net');
const express = require('express');
const auth = require('./../auth');
const { istGesperrt, sichererLookup } = require('./../ziel-pruefung');
const { HttpError, normalizeTargetUrl } = require('./../validate');

const PAGE_TIMEOUT_MS = 7000;
const IMAGE_TIMEOUT_MS = 7000;
const MAX_PAGE_BYTES = 768 * 1024;
const MAX_IMAGE_BYTES = 512 * 1024;
const MAX_CANDIDATES = 8;
const MAX_RESULTS = 4;
const MAX_REDIRECTS = 3;
// Bremse gegen Missbrauch als Abruf-Relais: je Benutzer hoechstens so viele Abrufe pro Minute
const ABRUFE_PRO_MINUTE = 30;
const USER_AGENT =
  'Mozilla/5.0 (compatible; HomelabDashboard/1.0; +http://localhost) IconFetcher';

/** Antwort eines http(s).request mit Byte-Limit einlesen. */
function leseAntwort(res, maxBytes) {
  return new Promise((resolve, reject) => {
    const buffers = [];
    let total = 0;
    res.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        res.destroy();
        reject(new HttpError(413, 'Die Antwort ist zu gross.'));
        return;
      }
      buffers.push(chunk);
    });
    res.on('end', () => resolve(Buffer.concat(buffers)));
    res.on('error', reject);
  });
}

function einzelAbruf(url, timeoutMs, maxBytes, accept) {
  return new Promise((resolve, reject) => {
    const ziel = new URL(url);
    if (!['http:', 'https:'].includes(ziel.protocol)) {
      reject(new HttpError(400, 'Nur http- und https-Adressen.'));
      return;
    }
    const literal = ziel.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(literal) && istGesperrt(literal)) {
      reject(new HttpError(400, 'Dieses Ziel ist fuer die Icon-Suche gesperrt.'));
      return;
    }
    const modul = ziel.protocol === 'https:' ? https : http;
    const req = modul.request(
      ziel,
      {
        method: 'GET',
        lookup: sichererLookup,
        timeout: timeoutMs,
        headers: { 'User-Agent': USER_AGENT, Accept: accept, 'Accept-Encoding': 'identity' },
      },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          resolve({ weiter: new URL(res.headers.location, ziel).toString() });
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          reject(new HttpError(502, `Antwort ${status} von ${ziel.origin}`));
          return;
        }
        leseAntwort(res, maxBytes)
          .then((body) =>
            resolve({
              body,
              contentType: String(res.headers['content-type'] || '').split(';')[0].trim().toLowerCase(),
              finalUrl: ziel.toString(),
            })
          )
          .catch(reject);
      }
    );
    const gesamt = setTimeout(() => req.destroy(new Error('Zeitueberschreitung')), timeoutMs);
    req.on('timeout', () => req.destroy(new Error('Zeitueberschreitung')));
    req.on('error', (err) => reject(err.code === 'ZIEL_GESPERRT' ? new HttpError(400, err.message) : err));
    req.on('close', () => clearTimeout(gesamt));
    req.end();
  });
}

/** GET mit hoechstens MAX_REDIRECTS Weiterleitungen; jedes Ziel wird erneut geprueft. */
async function httpGet(url, timeoutMs, maxBytes, accept) {
  let aktuell = url;
  for (let i = 0; i <= MAX_REDIRECTS; i += 1) {
    const r = await einzelAbruf(aktuell, timeoutMs, maxBytes, accept);
    if (!r.weiter) return r;
    aktuell = r.weiter;
  }
  throw new HttpError(502, 'Zu viele Weiterleitungen.');
}

/**
 * Bildtyp bestimmen. Nur echte Bilder werden zurueckgegeben: entweder meldet der
 * Server image/* und der Inhalt passt dazu, oder der Inhalt hat eine bekannte
 * Bildsignatur. So laesst sich die Icon-Suche nicht zum Auslesen beliebiger
 * Inhalte (z. B. interner Seiten) missbrauchen.
 */
function signaturMime(buf) {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 6 && /^GIF8[79]a/.test(buf.subarray(0, 6).toString('latin1'))) return 'image/gif';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (buf.length >= 4 && buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0) return 'image/x-icon';
  if (buf.length >= 12 && buf.subarray(4, 12).toString('latin1') === 'ftypavif') return 'image/avif';
  const kopf = buf.subarray(0, 1024).toString('utf8').replace(/^\uFEFF/, '').trimStart().toLowerCase();
  if (kopf.startsWith('<svg') || (kopf.startsWith('<?xml') && kopf.includes('<svg'))) return 'image/svg+xml';
  return '';
}

function guessMime(_url, _contentType, body) {
  return signaturMime(body || Buffer.alloc(0));
}

const abrufe = new Map();
function abrufBremse(req, _res, next) {
  const jetzt = Date.now();
  const key = String(req.user.id);
  const e = abrufe.get(key);
  if (!e || jetzt - e.start > 60000) abrufe.set(key, { start: jetzt, n: 1 });
  else if (++e.n > ABRUFE_PRO_MINUTE) return next(new HttpError(429, 'Zu viele Icon-Abrufe. Bitte kurz warten.'));
  if (abrufe.size > 1000) for (const [k, v] of abrufe) if (jetzt - v.start > 60000) abrufe.delete(k);
  next();
}

/** Icon-Kandidaten aus dem HTML-Kopf sammeln (ohne Parser-Abhaengigkeit). */
function extractCandidates(html, baseUrl) {
  const found = [];
  const push = (href, weight, rel) => {
    if (!href) return;
    try {
      const abs = new URL(href, baseUrl).toString();
      if (!/^https?:/i.test(abs)) return;
      if (found.some((c) => c.url === abs)) return;
      found.push({ url: abs, weight, rel });
    } catch {
      /* ungueltige URL ignorieren */
    }
  };

  const linkTags = html.match(/<link\b[^>]*>/gi) || [];
  for (const tag of linkTags) {
    const relMatch = tag.match(/\brel\s*=\s*["']?([^"'>]+)/i);
    const hrefMatch = tag.match(/\bhref\s*=\s*["']([^"']+)/i);
    if (!relMatch || !hrefMatch) continue;
    const rel = relMatch[1].toLowerCase();
    if (!/icon/.test(rel)) continue;

    const sizes = (tag.match(/\bsizes\s*=\s*["']?(\d+)/i) || [])[1];
    let weight = Number(sizes) || 0;
    if (rel.includes('apple-touch-icon')) weight += 180;
    if (rel.includes('mask-icon')) weight -= 50;
    push(hrefMatch[1], weight, rel);
  }

  // Open-Graph-Bild als optische Alternative
  const og = html.match(
    /<meta\b[^>]*property\s*=\s*["']og:image["'][^>]*content\s*=\s*["']([^"']+)/i
  );
  if (og) push(og[1], -10, 'og:image');

  found.sort((a, b) => b.weight - a.weight);
  return found.slice(0, MAX_CANDIDATES);
}

function createRouter() {
  const router = express.Router();
  router.use(auth.requireAuth);
  router.use(abrufBremse);

  /**
   * Ermittelt Icons zu einer Adresse: zuerst die im HTML deklarierten,
   * danach die Standardpfade /favicon.ico und /apple-touch-icon.png.
   */
  router.post('/fetch', async (req, res, next) => {
    try {
      const target = normalizeTargetUrl(req.body && req.body.url);
      const origin = new URL(target).origin;
      const notes = [];
      let candidates = [];

      try {
        const page = await httpGet(
          target,
          PAGE_TIMEOUT_MS,
          MAX_PAGE_BYTES,
          'text/html,application/xhtml+xml'
        );
        const html = page.body.toString('utf8');
        candidates = extractCandidates(html, page.finalUrl);
        const titleMatch = html.match(/<title[^>]*>([^<]{1,160})<\/title>/i);
        if (titleMatch) notes.push(titleMatch[1].trim());
      } catch (err) {
        notes.push(`Seite nicht lesbar (${err.message})`);
      }

      for (const fallback of ['/favicon.ico', '/apple-touch-icon.png', '/favicon.png']) {
        const abs = `${origin}${fallback}`;
        if (!candidates.some((c) => c.url === abs)) {
          candidates.push({ url: abs, weight: -100, rel: 'fallback' });
        }
      }

      const icons = [];
      for (const candidate of candidates) {
        if (icons.length >= MAX_RESULTS) break;
        try {
          const image = await httpGet(candidate.url, IMAGE_TIMEOUT_MS, MAX_IMAGE_BYTES, 'image/*');
          if (!image.body.length) continue;
          const mime = guessMime(candidate.url, image.contentType, image.body);
          if (!mime) continue;
          icons.push({
            source: candidate.url,
            rel: candidate.rel,
            dataUrl: `data:${mime};base64,${image.body.toString('base64')}`,
            bytes: image.body.length,
          });
        } catch {
          /* Kandidat nicht abrufbar - naechster Versuch */
        }
      }

      if (!icons.length) {
        return res.status(404).json({
          error:
            'Es konnte kein Bild gefunden werden. Bitte ein Bild manuell hochladen oder eine Bild-URL angeben.',
          title: notes[0] || '',
          notes,
        });
      }

      res.json({ icons, title: notes[0] || '', notes });
    } catch (err) {
      next(err);
    }
  });

  /** Ein einzelnes Bild von einer URL holen und als Data-URL zurueckgeben. */
  router.post('/download', async (req, res, next) => {
    try {
      const url = normalizeTargetUrl(req.body && req.body.url);
      const image = await httpGet(url, IMAGE_TIMEOUT_MS, MAX_IMAGE_BYTES, 'image/*');
      const mime = guessMime(url, image.contentType, image.body);
      if (!mime) throw new HttpError(415, 'Die Adresse liefert kein Bild.');
      res.json({
        icon: {
          source: url,
          dataUrl: `data:${mime};base64,${image.body.toString('base64')}`,
          bytes: image.body.length,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { createRouter, signaturMime, extractCandidates };
