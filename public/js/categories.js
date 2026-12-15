/* Kategorien: eigene Reiter auf der Hauptseite (z.B. Server, Amateurfunk,
   Zuhause, KI). Gespeichert in den Benutzer-Einstellungen:
     settings.categories  - Liste { id, name, icon, accent, backgroundImage, layout, tileSize }
     settings.categoryOf  - Zuordnung { [Lesezeichen-ID]: Kategorie-ID }
   Leere Felder einer Kategorie bedeuten "wie in den allgemeinen Einstellungen". */

import { confirmDialog, esc, icon, toast } from './util.js';

export const ALL = 'all';
export const NONE = 'none';

const STORAGE_KEY = 'hd:category';
const MAX_BACKGROUND_BYTES = 1536 * 1024;

/** Vorschlaege fuer das Symbol einer Kategorie (frei aenderbar). */
export const ICON_SUGGESTIONS = ['🖥️', '📡', '🏠', '🤖', '🎬', '🛠️', '🌐', '🔒', '📊', '🎮', '💾', '⚡'];

export function categoriesOf(settings) {
  return Array.isArray(settings.categories) ? settings.categories : [];
}

export function categoryIdOf(settings, bookmark) {
  const map = settings.categoryOf || {};
  const id = map[String(bookmark.id)];
  return id && categoriesOf(settings).some((c) => c.id === id) ? id : '';
}

export function findCategory(settings, id) {
  return categoriesOf(settings).find((c) => c.id === id) || null;
}

export function newCategoryId() {
  return `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/* --------------------------- Aktiver Reiter ---------------------------- */

export function storedCategory() {
  try {
    return localStorage.getItem(STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function storeCategory(id) {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    /* ohne Speicher wird nur nicht gemerkt */
  }
}

/**
 * Liste der Reiter in Anzeige-Reihenfolge. "Alle" nur, wenn eingeschaltet,
 * "Ohne Kategorie" nur, wenn es dort sichtbare Lesezeichen gibt.
 */
export function tabsFor(settings, bookmarks) {
  const categories = categoriesOf(settings);
  if (!categories.length) return [];
  const tabs = [];
  if (settings.showAllCategory !== false) tabs.push({ id: ALL, name: 'Alle', icon: '' });
  for (const category of categories) tabs.push(category);
  if (bookmarks.some((b) => !categoryIdOf(settings, b))) {
    tabs.push({ id: NONE, name: 'Ohne Kategorie', icon: '' });
  }
  return tabs;
}

/** Gueltigen aktiven Reiter bestimmen (gemerkter Wert oder erster Reiter). */
export function resolveActive(settings, bookmarks, wanted) {
  const tabs = tabsFor(settings, bookmarks);
  if (!tabs.length) return ALL;
  return tabs.some((t) => t.id === wanted) ? wanted : tabs[0].id;
}

export function inCategory(settings, bookmark, active) {
  if (active === ALL) return true;
  const id = categoryIdOf(settings, bookmark);
  return active === NONE ? !id : id === active;
}

/**
 * Einstellungen, die fuer den Reiter gelten: allgemeine Werte, ueberlagert von
 * den gesetzten Feldern der Kategorie. "Alle" zeigt immer das Raster, weil sich
 * frei platzierte Kacheln verschiedener Kategorien ueberlagern wuerden.
 */
export function effectiveFor(settings, active) {
  const category = findCategory(settings, active);
  if (!category) return settings;
  const result = { ...settings };
  if (category.accent) result.accent = category.accent;
  if (category.backgroundImage) result.backgroundImage = category.backgroundImage;
  if (category.layout) result.layout = category.layout;
  if (category.tileSize) result.tileSize = category.tileSize;
  return result;
}

/* ------------------------- Positionen je Kategorie ---------------------- */

/** Legt die eigenen Positionen der Kategorie ueber die Lesezeichen; ohne
 *  eigenen Eintrag gilt "keine Position" (wird dann frei vorbelegt), damit die
 *  Anordnung unter "Alle" eine Kategorie nicht stoert und umgekehrt. */
export function withCategoryPositions(bookmarks, category) {
  if (!category) return bookmarks;
  const positions = category.positions || {};
  return bookmarks.map((b) => {
    const pos = positions[String(b.id)];
    return { ...b, posX: pos ? pos[0] : null, posY: pos ? pos[1] : null };
  });
}

/** Rastervorbelegung fuer Kacheln ohne Position: nimmt nur Plaetze, die keine
 *  bereits platzierte Kachel belegt, damit die freie Anordnung nicht wegen
 *  Ueberlappung auf das Raster zurueckfaellt. */
export function fillFreeSlots(bookmarks) {
  const COLS = 6;
  const W = 15.5;
  const H = 21;
  const placed = bookmarks.filter((b) => b.posX !== null && b.posY !== null);
  const taken = (x, y) =>
    placed.some((p) => Math.abs(p.posX - x) < W && Math.abs(p.posY - y) < H);
  let slot = 0;
  return bookmarks.map((b) => {
    if (b.posX !== null && b.posY !== null) return b;
    let x;
    let y;
    do {
      x = (slot % COLS) * W + 1;
      y = Math.floor(slot / COLS) * H + 1;
      slot += 1;
    } while (taken(x, y) && slot < 5000);
    const result = { ...b, posX: x, posY: y };
    placed.push(result);
    return result;
  });
}

/* ---------------------- Hintergrundbild verkleinern -------------------- */

/** Verkleinert ein Bild auf hoechstens 1920 px Breite (JPEG), damit mehrere
 *  Kategorien eigene Hintergruende haben koennen. */
export function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Bitte eine Bilddatei waehlen.'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, 1920 / img.naturalWidth, 1200 / img.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.82, 0.7, 0.55, 0.4]) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.length <= MAX_BACKGROUND_BYTES) {
          resolve(dataUrl);
          return;
        }
      }
      reject(new Error('Das Bild ist auch verkleinert noch zu gross.'));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Das Bild konnte nicht gelesen werden.'));
    };
    img.src = url;
  });
}

/* ------------------------------ Dialog --------------------------------- */

function optionList(values, current) {
  return values
    .map(
      ([value, label]) =>
        `<option value="${esc(value)}" ${current === value ? 'selected' : ''}>${esc(label)}</option>`
    )
    .join('');
}

/**
 * Dialog zum Anlegen/Bearbeiten einer Kategorie.
 * Ergebnis: { action: 'save', category } | { action: 'delete' } | null.
 */
export function categoryDialog(category, { globalAccent = '#38bdf8' } = {}) {
  const isNew = !category;
  const draft = category
    ? { ...category }
    : { id: newCategoryId(), name: '', icon: '', accent: '', backgroundImage: '', layout: '', tileSize: '' };

  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal category-modal" role="dialog" aria-modal="true" aria-labelledby="catDlgTitle">
        <h2 id="catDlgTitle">${isNew ? 'Neue Kategorie' : 'Kategorie bearbeiten'}</h2>
        <p class="hint">Leere Felder uebernehmen die allgemeinen Einstellungen.</p>
        <div class="field">
          <label for="catName">Name *</label>
          <input type="text" id="catName" maxlength="40" value="${esc(draft.name)}"
                 placeholder="z.B. Server, Amateurfunk, Zuhause, KI">
        </div>
        <div class="field">
          <label for="catIcon">Symbol (Emoji, optional)</label>
          <div class="row">
            <input type="text" id="catIcon" maxlength="16" value="${esc(draft.icon)}" style="max-width:90px">
            <div class="icon-suggest">
              ${ICON_SUGGESTIONS.map(
                (s) => `<button type="button" class="chip" data-icon="${esc(s)}">${esc(s)}</button>`
              ).join('')}
            </div>
          </div>
        </div>
        <div class="field">
          <label class="switch">
            <input type="checkbox" id="catAccentOn" ${draft.accent ? 'checked' : ''}>
            <span>Eigene Akzentfarbe</span>
          </label>
          <input type="color" id="catAccent" value="${esc(draft.accent || globalAccent)}"
                 ${draft.accent ? '' : 'disabled'} style="margin-top:8px">
        </div>
        <div class="field">
          <label>Eigenes Hintergrundbild</label>
          <div class="row">
            <label class="btn btn-sm" style="margin:0">
              ${icon('image')} Bild hochladen
              <input type="file" id="catBgFile" accept="image/*" class="hidden">
            </label>
            <button type="button" class="btn btn-sm" id="catBgUrl">${icon('download')} Bild-URL</button>
            <button type="button" class="btn btn-sm btn-danger" id="catBgClear">${icon('close')} Entfernen</button>
          </div>
          <div class="cat-bg-preview" id="catBgPreview"></div>
        </div>
        <div class="field-row">
          <div class="field">
            <label for="catLayout">Anordnung</label>
            <select id="catLayout">${optionList(
              [['', 'Wie allgemein'], ['grid', 'Raster'], ['free', 'Frei im Raum']],
              draft.layout
            )}</select>
          </div>
          <div class="field">
            <label for="catTileSize">Kachelgroesse</label>
            <select id="catTileSize">${optionList(
              [['', 'Wie allgemein'], ['small', 'Klein'], ['medium', 'Mittel'], ['large', 'Gross']],
              draft.tileSize
            )}</select>
          </div>
        </div>
        <div class="modal-actions">
          ${isNew ? '' : `<button type="button" class="btn btn-danger" data-act="delete">${icon('trash')} Loeschen</button>`}
          <div class="spacer"></div>
          <button type="button" class="btn" data-act="cancel">Abbrechen</button>
          <button type="button" class="btn btn-primary" data-act="save">${icon('save')} Speichern</button>
        </div>
      </div>`;

    const $ = (sel) => backdrop.querySelector(sel);
    const close = (result) => {
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
      resolve(result);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') close(null);
    };

    const showBg = () => {
      const preview = $('#catBgPreview');
      preview.style.backgroundImage = draft.backgroundImage
        ? `url("${String(draft.backgroundImage).replace(/"/g, '%22')}")`
        : '';
      preview.textContent = draft.backgroundImage ? '' : 'Kein eigenes Bild';
    };
    showBg();

    backdrop.querySelectorAll('[data-icon]').forEach((button) => {
      button.addEventListener('click', () => {
        $('#catIcon').value = button.dataset.icon;
      });
    });
    $('#catAccentOn').addEventListener('change', (e) => {
      $('#catAccent').disabled = !e.target.checked;
    });
    $('#catBgFile').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        draft.backgroundImage = await shrinkImage(file);
        showBg();
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        e.target.value = '';
      }
    });
    $('#catBgUrl').addEventListener('click', () => {
      const url = window.prompt('Adresse des Bildes (http/https):', '');
      if (!url) return;
      if (!/^https?:\/\//i.test(url.trim())) {
        toast('Nur http- oder https-Adressen.', 'error');
        return;
      }
      draft.backgroundImage = url.trim();
      showBg();
    });
    $('#catBgClear').addEventListener('click', () => {
      draft.backgroundImage = '';
      showBg();
    });

    const save = () => {
      const name = $('#catName').value.trim();
      if (!name) {
        toast('Bitte einen Namen eintragen.', 'error');
        $('#catName').focus();
        return;
      }
      close({
        action: 'save',
        category: {
          ...draft,
          name,
          icon: $('#catIcon').value.trim(),
          accent: $('#catAccentOn').checked ? $('#catAccent').value.toLowerCase() : '',
          layout: $('#catLayout').value,
          tileSize: $('#catTileSize').value,
        },
      });
    };

    backdrop.addEventListener('click', async (event) => {
      if (event.target === backdrop) return close(null);
      const button = event.target.closest('[data-act]');
      if (!button) return;
      if (button.dataset.act === 'cancel') close(null);
      if (button.dataset.act === 'save') save();
      if (button.dataset.act === 'delete') {
        const ok = await confirmDialog({
          title: 'Kategorie loeschen',
          message: `"${draft.name}" loeschen? Die Lesezeichen bleiben erhalten und landen unter "Ohne Kategorie".`,
          confirmText: 'Loeschen',
          danger: true,
        });
        if (ok) close({ action: 'delete' });
      }
    });
    $('#catName').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') save();
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(backdrop);
    $('#catName').focus();
  });
}

/** Wendet das Dialog-Ergebnis auf die Einstellungen an (liefert ein Teil-Patch). */
export function applyDialogResult(settings, original, result) {
  const categories = categoriesOf(settings).slice();
  if (result.action === 'delete') {
    const categoryOf = { ...(settings.categoryOf || {}) };
    for (const [key, value] of Object.entries(categoryOf)) {
      if (value === original.id) delete categoryOf[key];
    }
    return { categories: categories.filter((c) => c.id !== original.id), categoryOf };
  }
  const index = categories.findIndex((c) => c.id === result.category.id);
  if (index >= 0) categories[index] = result.category;
  else categories.push(result.category);
  return { categories };
}

/** Kategorie-Auswahl (fuer Editor und Liste). */
export function categorySelect(settings, currentId, attrs = '') {
  return `<select ${attrs}>
      <option value="">Ohne Kategorie</option>
      ${categoriesOf(settings)
        .map(
          (c) =>
            `<option value="${esc(c.id)}" ${c.id === currentId ? 'selected' : ''}>${esc(
              `${c.icon ? `${c.icon} ` : ''}${c.name}`
            )}</option>`
        )
        .join('')}
    </select>`;
}
