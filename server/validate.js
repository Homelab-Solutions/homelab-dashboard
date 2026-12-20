'use strict';

const { DEFAULT_SETTINGS, SEARCH_ENGINES, CATEGORY_LIMITS } = require('./defaults');
const config = require('./config');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function str(value, max, fallback = '') {
  if (value === undefined || value === null) return fallback;
  return String(value).slice(0, max).trim();
}

function bool(value, fallback = false) {
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === 1 || value === '1') return true;
  if (value === 'false' || value === 0 || value === '0') return false;
  return fallback;
}

function num(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function normalizeHex(value, fallback = '') {
  const v = str(value, 16);
  if (!v) return fallback;
  const withHash = v.startsWith('#') ? v : `#${v}`;
  if (!HEX_RE.test(withHash)) return fallback;
  if (withHash.length === 4) {
    // #abc -> #aabbcc
    return (
      '#' +
      withHash
        .slice(1)
        .split('')
        .map((c) => c + c)
        .join('')
    ).toLowerCase();
  }
  return withHash.toLowerCase();
}

/** Erlaubt http/https sowie Data-URLs fuer hochgeladene Bilder. */
function normalizeImage(value, maxBytes, field) {
  const v = typeof value === 'string' ? value.trim() : '';
  if (!v) return '';
  if (v.startsWith('data:image/')) {
    if (Buffer.byteLength(v, 'utf8') > maxBytes) {
      throw new HttpError(
        413,
        `${field} ist zu gross (max. ${Math.round(maxBytes / 1024)} KB).`
      );
    }
    return v;
  }
  // Eigene Pfade ("/bild.png") ja, protokoll-relative Adressen ("//fremd.example") nein
  if (/^https?:\/\//i.test(v) || (v.startsWith('/') && !v.startsWith('//') && !v.startsWith('/\\'))) {
    return v.slice(0, 2048);
  }
  throw new HttpError(400, `${field}: nur http(s)-Adressen oder Bild-Uploads erlaubt.`);
}

/** URL eines Lesezeichens - ohne Schema wird https:// ergaenzt. */
function normalizeTargetUrl(value) {
  let v = str(value, 2048);
  if (!v) throw new HttpError(400, 'Die URL darf nicht leer sein.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) v = `https://${v}`;
  let parsed;
  try {
    parsed = new URL(v);
  } catch {
    throw new HttpError(400, 'Die URL ist ungueltig.');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new HttpError(400, 'Es sind nur http- und https-Adressen erlaubt.');
  }
  return parsed.toString();
}

function normalizeTags(value) {
  let list = [];
  if (Array.isArray(value)) list = value;
  else if (typeof value === 'string') list = value.split(',');
  return list
    .map((t) => String(t).trim())
    .filter(Boolean)
    .slice(0, 12)
    .map((t) => t.slice(0, 32))
    .join(', ')
    .slice(0, 255);
}

function normalizeBookmark(input = {}) {
  const title = str(input.title, 120);
  if (!title) throw new HttpError(400, 'Der Titel darf nicht leer sein.');
  return {
    title,
    url: normalizeTargetUrl(input.url),
    description: str(input.description, 2000),
    tags: normalizeTags(input.tags),
    icon: normalizeImage(input.icon, config.limits.iconBytes, 'Das Icon'),
    color: normalizeHex(input.color, '#1e293b'),
    text_color: normalizeHex(input.text_color, '#ffffff'),
    enabled: bool(input.enabled, true) ? 1 : 0,
    shared: bool(input.shared, false) ? 1 : 0,
    pos_x: input.pos_x === null || input.pos_x === undefined ? null : num(input.pos_x, 0, 100, 0),
    pos_y: input.pos_y === null || input.pos_y === undefined ? null : num(input.pos_y, 0, 1000, 0),
  };
}

const CATEGORY_ID_RE = /^[a-z0-9]{1,24}$/;
const TILE_SIZES = ['small', 'medium', 'large'];

/** Kategorien pruefen; ungueltige oder doppelte Eintraege werden verworfen. */
function normalizeCategories(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const result = [];
  for (const raw of value) {
    if (result.length >= CATEGORY_LIMITS.maxCategories) break;
    if (!raw || typeof raw !== 'object') continue;
    const id = str(raw.id, 24).toLowerCase();
    const name = str(raw.name, 40);
    if (!CATEGORY_ID_RE.test(id) || seen.has(id) || !name) continue;
    seen.add(id);
    result.push({
      id,
      name,
      icon: str(raw.icon, 16),
      accent: normalizeHex(raw.accent, ''),
      backgroundImage: normalizeImage(
        raw.backgroundImage,
        CATEGORY_LIMITS.backgroundBytes,
        `Das Hintergrundbild der Kategorie "${name}"`
      ),
      layout: ['grid', 'free'].includes(raw.layout) ? raw.layout : '',
      tileSize: TILE_SIZES.includes(raw.tileSize) ? raw.tileSize : '',
      positions: normalizeCategoryPositions(raw.positions),
    });
  }
  return result;
}

/** Eigene Kachelpositionen je Kategorie: { "<Lesezeichen-ID>": [x%, y%] }. */
function normalizeCategoryPositions(value) {
  const result = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return result;
  let count = 0;
  for (const [key, pos] of Object.entries(value)) {
    if (count >= CATEGORY_LIMITS.maxAssignments) break;
    const bookmarkId = Number(key);
    if (!Number.isInteger(bookmarkId) || bookmarkId <= 0) continue;
    if (!Array.isArray(pos) || pos.length !== 2) continue;
    const [x, y] = pos.map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    // Y darf ueber 100 % liegen: die freie Flaeche waechst bei vielen Kacheln nach unten.
    const clamp = (n, max) => Math.round(Math.min(Math.max(n, 0), max) * 100) / 100;
    result[String(bookmarkId)] = [clamp(x, 100), clamp(y, 1000)];
    count += 1;
  }
  return result;
}

/** Zuordnung Lesezeichen -> Kategorie; nur bekannte Kategorien bleiben. */
function normalizeCategoryOf(value, categories) {
  const valid = new Set(categories.map((c) => c.id));
  const result = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return result;
  let count = 0;
  for (const [key, categoryId] of Object.entries(value)) {
    if (count >= CATEGORY_LIMITS.maxAssignments) break;
    const bookmarkId = Number(key);
    if (!Number.isInteger(bookmarkId) || bookmarkId <= 0) continue;
    if (typeof categoryId !== 'string' || !valid.has(categoryId)) continue;
    result[String(bookmarkId)] = categoryId;
    count += 1;
  }
  return result;
}

/** Eigene Suchmaschine: nur http(s)-Vorlagen (kein javascript: o. ae.). */
function normalizeSearchUrl(value) {
  const v = str(value, 512);
  if (!v) return '';
  return /^https?:\/\/[^\s]+$/i.test(v) ? v : '';
}

const THEMES = ['auto', 'dark', 'light', 'graphit', 'papier'];

function normalizeSettings(input = {}) {
  const base = { ...DEFAULT_SETTINGS };
  const engine = str(input.searchEngine, 32).toLowerCase();
  const categories = normalizeCategories(input.categories);

  return {
    ...base,
    theme: THEMES.includes(input.theme) ? input.theme : 'dark',
    accent: normalizeHex(input.accent, base.accent),
    backgroundImage: normalizeImage(
      input.backgroundImage,
      config.limits.backgroundBytes,
      'Das Hintergrundbild'
    ),
    backgroundBlur: num(input.backgroundBlur, 0, 30, base.backgroundBlur),
    backgroundDim: num(input.backgroundDim, 0, 90, base.backgroundDim),
    searchEnabled: bool(input.searchEnabled, base.searchEnabled),
    searchEngine: SEARCH_ENGINES[engine] ? engine : base.searchEngine,
    searchCustomUrl: normalizeSearchUrl(input.searchCustomUrl),
    searchTarget: input.searchTarget === 'same' ? 'same' : 'new',
    openIn: input.openIn === 'same' ? 'same' : 'new',
    layout: input.layout === 'free' ? 'free' : 'grid',
    frameOpacity: num(input.frameOpacity, 0, 100, base.frameOpacity),
    frameBlur: num(input.frameBlur, 0, 30, base.frameBlur),
    tileSize: ['small', 'medium', 'large'].includes(input.tileSize)
      ? input.tileSize
      : base.tileSize,
    showTitles: bool(input.showTitles, base.showTitles),
    showDescriptions: bool(input.showDescriptions, base.showDescriptions),
    showTags: bool(input.showTags, base.showTags),
    showGreeting: bool(input.showGreeting, base.showGreeting),
    showClock: bool(input.showClock, base.showClock),
    dashboardTitle: str(input.dashboardTitle, 60) || base.dashboardTitle,
    categories,
    categoryOf: normalizeCategoryOf(input.categoryOf, categories),
    showAllCategory: bool(input.showAllCategory, base.showAllCategory),
  };
}

const USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/;

function normalizeUsername(value) {
  const v = str(value, 32).toLowerCase();
  if (!USERNAME_RE.test(v)) {
    throw new HttpError(
      400,
      'Benutzername: 3-32 Zeichen, erlaubt sind Buchstaben, Zahlen, Punkt, Bindestrich und Unterstrich.'
    );
  }
  return v;
}

function checkPassword(value) {
  const v = typeof value === 'string' ? value : '';
  if (v.length < 8) {
    throw new HttpError(400, 'Das Passwort muss mindestens 8 Zeichen lang sein.');
  }
  if (v.length > 200) throw new HttpError(400, 'Das Passwort ist zu lang.');
  return v;
}

/** Benutzer aus einer Sicherung pruefen (Name, Rolle, Passwort-Hash im scrypt-Format). */
function normalizeBackupUser(u) {
  const id = Number(u && u.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Ungueltige Benutzer-ID in der Sicherung.');
  const username = normalizeUsername(u.username);
  const hash = typeof u.password_hash === 'string' ? u.password_hash : '';
  if (!/^scrypt\$\d{1,7}\$\d{1,3}\$\d{1,3}\$[0-9a-f]{16,128}\$[0-9a-f]{32,256}$/.test(hash)) {
    throw new HttpError(400, `Ungueltiger Passwort-Hash fuer "${username}".`);
  }
  return {
    id,
    username,
    display_name: str(u.display_name, 64) || username,
    password_hash: hash,
    role: u.role === 'admin' ? 'admin' : 'user',
    must_change_password: Number(u.must_change_password) ? 1 : 0,
    token_version: Math.max(0, Math.floor(Number(u.token_version) || 0)),
    created_at: str(u.created_at, 40) || undefined,
  };
}

/** Lesezeichen aus einer Sicherung: dieselben Regeln wie beim Anlegen, IDs bleiben. */
function normalizeBackupBookmark(b, userIds) {
  const id = Number(b && b.id);
  const userId = Number(b && b.user_id);
  if (!Number.isInteger(id) || id <= 0 || !userIds.has(userId)) return null;
  try {
    return {
      ...normalizeBookmark(b),
      id,
      user_id: userId,
      sort_order: Math.floor(num(b.sort_order, 0, 1e6, 0)),
    };
  } catch {
    return null;
  }
}

module.exports = {
  HttpError,
  normalizeBackupUser,
  normalizeBackupBookmark,
  THEMES,
  normalizeBookmark,
  normalizeSettings,
  normalizeCategories,
  normalizeUsername,
  normalizeImage,
  normalizeHex,
  normalizeTargetUrl,
  checkPassword,
  str,
  bool,
  num,
};
