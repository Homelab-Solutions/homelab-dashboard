import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  ALL,
  NONE,
  applyDialogResult,
  effectiveFor,
  inCategory,
  resolveActive,
  tabsFor,
} from '../public/js/categories.js';

const require = createRequire(import.meta.url);
const { normalizeSettings } = require('../server/validate.js');

const base = {
  accent: '#38bdf8',
  layout: 'grid',
  tileSize: 'medium',
  backgroundImage: '',
  showAllCategory: true,
  categories: [
    { id: 'srv', name: 'Server', icon: '', accent: '#ff0000', backgroundImage: '', layout: 'free', tileSize: '' },
    { id: 'funk', name: 'Amateurfunk', icon: '', accent: '', backgroundImage: '', layout: '', tileSize: 'large' },
  ],
  categoryOf: { 1: 'srv', 2: 'funk' },
};
const bookmarks = [{ id: 1 }, { id: 2 }, { id: 3 }];

test('Server: Kategorien werden geprueft, ungueltige verworfen', () => {
  const s = normalizeSettings({
    categories: [
      { id: 'a1', name: ' KI ', layout: 'quer', tileSize: 'riesig', accent: 'xyz' },
      { id: 'a1', name: 'Doppelt' },
      { id: 'Boese!', name: 'x' },
      { id: 'a2', name: '' },
    ],
    categoryOf: { 5: 'a1', 6: 'gibtsnicht', abc: 'a1' },
  });
  assert.deepEqual(s.categories, [
    { id: 'a1', name: 'KI', icon: '', accent: '', backgroundImage: '', layout: '', tileSize: '', positions: {} },
  ]);
  assert.deepEqual(s.categoryOf, { 5: 'a1' });
  assert.equal(s.showAllCategory, true);
});

test('Server: alte Einstellungen ohne Kategorien bleiben gueltig', () => {
  const s = normalizeSettings({ theme: 'light' });
  assert.deepEqual(s.categories, []);
  assert.deepEqual(s.categoryOf, {});
});

test('Server: Hintergrundbild einer Kategorie nur http(s) oder Bild-Upload', () => {
  assert.throws(() =>
    normalizeSettings({ categories: [{ id: 'a', name: 'A', backgroundImage: 'javascript:alert(1)' }] })
  );
});

test('Reiter: Alle, Kategorien, Ohne Kategorie (nur bei Bedarf)', () => {
  assert.deepEqual(tabsFor(base, bookmarks).map((t) => t.id), [ALL, 'srv', 'funk', NONE]);
  assert.deepEqual(tabsFor(base, bookmarks.slice(0, 2)).map((t) => t.id), [ALL, 'srv', 'funk']);
  assert.deepEqual(
    tabsFor({ ...base, showAllCategory: false }, bookmarks.slice(0, 2)).map((t) => t.id),
    ['srv', 'funk']
  );
  assert.deepEqual(tabsFor({ ...base, categories: [] }, bookmarks), []);
});

test('Aktiver Reiter faellt auf den ersten zurueck', () => {
  assert.equal(resolveActive(base, bookmarks, 'funk'), 'funk');
  assert.equal(resolveActive(base, bookmarks, 'geloescht'), ALL);
  assert.equal(resolveActive({ ...base, categories: [] }, bookmarks, 'srv'), ALL);
});

test('Zuordnung: Kategorie, Ohne Kategorie, Alle', () => {
  assert.equal(inCategory(base, { id: 1 }, 'srv'), true);
  assert.equal(inCategory(base, { id: 2 }, 'srv'), false);
  assert.equal(inCategory(base, { id: 3 }, NONE), true);
  assert.equal(inCategory(base, { id: 3 }, ALL), true);
});

test('Darstellung: Kategorie ueberlagert nur gesetzte Felder, Alle = globale Einstellung', () => {
  const srv = effectiveFor(base, 'srv');
  assert.equal(srv.accent, '#ff0000');
  assert.equal(srv.layout, 'free');
  assert.equal(srv.tileSize, 'medium');
  const funk = effectiveFor(base, 'funk');
  assert.equal(funk.accent, '#38bdf8');
  assert.equal(funk.tileSize, 'large');
  assert.equal(effectiveFor({ ...base, layout: 'free' }, ALL).layout, 'free');
});

test('Loeschen entfernt Kategorie und ihre Zuordnungen, Lesezeichen bleiben', () => {
  const patch = applyDialogResult(base, base.categories[0], { action: 'delete' });
  assert.deepEqual(patch.categories.map((c) => c.id), ['funk']);
  assert.deepEqual(patch.categoryOf, { 2: 'funk' });
});

test('Positionen je Kategorie: Validierung und freie Vorbelegung', async () => {
  const s = normalizeSettings({
    categories: [{ id: 'srv', name: 'Server', positions: { 1: [10, 20], x: [1, 1], 2: [200, -5], 3: 'a' } }],
  });
  assert.deepEqual(s.categories[0].positions, { 1: [10, 20], 2: [100, 0] });
  const { fillFreeSlots, withCategoryPositions } = await import('../public/js/categories.js');
  const list = [{ id: 1, posX: 1, posY: 1 }, { id: 2, posX: null, posY: null }, { id: 3, posX: null, posY: null }];
  const filled = fillFreeSlots(list);
  assert.equal(filled[0].posX, 1);
  assert.notDeepEqual([filled[1].posX, filled[1].posY], [1, 1]);
  assert.notDeepEqual([filled[1].posX, filled[1].posY], [filled[2].posX, filled[2].posY]);
  const over = withCategoryPositions(list, { id: 'srv', positions: { 3: [50, 50] } });
  assert.deepEqual(over.map((b) => [b.posX, b.posY]), [[null, null], [null, null], [50, 50]]);
});
