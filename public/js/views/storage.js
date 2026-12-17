/* Datenspeicher (nur Administrator): Umstellung Datei <-> MariaDB. */

import { api } from '../api.js';
import { confirmDialog, esc, toast } from '../util.js';
import { state } from '../state.js';

let info = null;
let busy = false;

const NAMEN = { mariadb: 'MariaDB', file: 'Datei (dashboard.json)' };

export async function load() {
  info = await api.storageGet();
}

export function render(container) {
  if (state.user.role !== 'admin') {
    container.innerHTML = '<div class="page-head"><h1>Datenspeicher</h1></div><p class="hint">Nur für Administratoren.</p>';
    return;
  }
  container.innerHTML = `
    <div class="page-head">
      <div>
        <h1>Datenspeicher</h1>
        <small class="hint">Wo Benutzer, Lesezeichen und Einstellungen gespeichert werden.</small>
      </div>
    </div>
    <div id="stAnzeige" class="hint">Lade …</div>
    <form id="stForm" class="storage-form" autocomplete="off">
      <div class="field">
        <label for="stZiel">Ziel</label>
        <select id="stZiel">
          <option value="mysql">MariaDB</option>
          <option value="file">Datei (dashboard.json)</option>
        </select>
      </div>
      <div class="field-row">
        <div class="field"><label for="stHost">Host</label><input id="stHost" required></div>
        <div class="field"><label for="stPort">Port</label><input id="stPort" type="number" value="3306"></div>
      </div>
      <div class="field-row">
        <div class="field"><label for="stUser">Benutzer</label><input id="stUser" required></div>
        <div class="field"><label for="stPw">Passwort</label><input id="stPw" type="password"></div>
      </div>
      <div class="field"><label for="stDb">Datenbankname</label><input id="stDb" value="homelab_dashboard_db"></div>
      <div class="modal-actions">
        <button class="btn" type="button" id="stTest">Verbindung prüfen</button>
        <button class="btn btn-danger" type="button" id="stGo">Umstellen und Daten übernehmen</button>
      </div>
      <p class="hint" id="stHinweis"></p>
    </form>`;

  const stHinweis = (text) => {
    container.querySelector('#stHinweis').textContent = text;
  };
  const felder = () => ({
    host: container.querySelector('#stHost').value.trim(),
    port: Number(container.querySelector('#stPort').value) || 3306,
    user: container.querySelector('#stUser').value.trim(),
    password: container.querySelector('#stPw').value,
    database: container.querySelector('#stDb').value.trim(),
  });
  const zielSetzen = () => {
    const istDb = container.querySelector("#stZiel").value === "mysql";
    container.querySelectorAll(".field-row, #stDb, #stTest").forEach((el) => {
      const feld = el.id === "stDb" ? el.closest(".field") : el;
      if (feld) feld.hidden = !istDb;
    });
  };

  const anzeige = () => {
    const box = container.querySelector('#stAnzeige');
    if (!info) return;
    const umg = info.umgebung || {};
    const gesperrt = Boolean(info.gesperrt);
    const aktiv = NAMEN[info.aktiv] || info.aktiv;
    box.innerHTML = `
      <p>Aktiv: <b>${esc(aktiv)}</b>${info.gespeichert?.db ? ` · gespeichert: ${esc(info.gespeichert.db.user)}@${esc(info.gespeichert.db.host)}:${esc(info.gespeichert.db.port)}/${esc(info.gespeichert.db.database)}` : ''}</p>
      ${gesperrt ? `<p class="hint">Festgelegt per Umgebungsvariable (${umg.storage ? 'STORAGE' : ''}${umg.storage && umg.db ? ', ' : ''}${umg.db ? 'DB_*' : ''}). Die Umstellung ist gesperrt, bis die Variablen entfernt sind.</p>` : ''}
      ${info.neustartNoetig ? '<p class="hint"><b>Neustart des Containers nötig</b>, damit die neue Wahl gilt.</p>' : ''}`;
    container.querySelector('#stGo').disabled = gesperrt || busy;
    container.querySelector('#stTest').disabled = gesperrt || busy;
  };

  container.querySelector('#stZiel').addEventListener('change', zielSetzen);
  container.querySelector('#stTest').addEventListener('click', async () => {
    busy = true;
    anzeige();
    try {
      const r = await api.storageTest(felder());
      stHinweis(`Verbindung ok (MariaDB ${r.version}). Nichts wurde geschrieben.`);
    } catch (err) {
      stHinweis(err.message);
    } finally {
      busy = false;
      anzeige();
    }
  });
  container.querySelector('#stGo').addEventListener('click', async () => {
    const ziel = container.querySelector('#stZiel').value;
    const ok = await confirmDialog({
      title: 'Datenspeicher umstellen?',
      message: `Der gesamte Bestand wird nach „${NAMEN[ziel]}“ kopiert. Vorhandene Daten im Ziel werden ersetzt. Die Quelle bleibt erhalten. Wirksam nach einem Neustart des Containers.`,
      confirmText: 'Umstellen',
      danger: true,
    });
    if (!ok) return;
    busy = true;
    anzeige();
    try {
      const body = ziel === 'mysql' ? { ziel, bestaetigt: true, ...felder() } : { ziel, bestaetigt: true };
      const r = await api.storageSwitch(body);
      info = { ...info, neustartNoetig: true };
      toast(`Übernommen: ${Object.entries(r.anzahl).map(([k, v]) => `${v} ${k}`).join(', ')}`, 'success');
      stHinweis('Umstellung gespeichert. Jetzt den Container neu starten.');
    } catch (err) {
      stHinweis(err.message);
      toast(err.message, 'error');
    } finally {
      busy = false;
      anzeige();
    }
  });

  zielSetzen();
  anzeige();
  if (!info) {
    load().then(anzeige).catch((err) => stHinweis(err.message));
  }
}

export function invalidate() {
  info = null;
}
