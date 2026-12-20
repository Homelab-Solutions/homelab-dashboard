/* Anmeldeseite: Zugangsdaten pruefen und ins Dashboard weiterleiten. */

import { api } from './api.js';
import { $ } from './util.js';
import { passwortAugen } from './passwort-auge.js';

passwortAugen();

const form = $('#loginForm');
const username = $('#username');
const password = $('#password');
const button = $('#loginBtn');
const errorBox = $('#loginError');

function showError(message) {
  errorBox.textContent = message;
  errorBox.classList.remove('hidden');
}

function clearError() {
  errorBox.textContent = '';
  errorBox.classList.add('hidden');
}

/** Bereits angemeldet? Dann direkt auf das Dashboard. */
api
  .me()
  .then(({ user }) => {
    if (user) window.location.replace('/');
  })
  .catch(() => {
    /* nicht angemeldet - Formular bleibt sichtbar */
  });

/** Erststart: Standard-Zugangsdaten deutlich anzeigen, solange sie noch gelten. */
fetch('/api/auth/erststart', { credentials: 'same-origin' })
  .then((r) => (r.ok ? r.json() : null))
  .then((info) => {
    if (!info || !info.aktiv) return;
    const box = $('#erststart');
    const titel = document.createElement('strong');
    titel.textContent = 'Erste Anmeldung';
    const zeile = document.createElement('div');
    zeile.textContent = info.ausUmgebung
      ? `Benutzer: ${info.benutzer} - Passwort: wie in ADMIN_PASSWORD gesetzt`
      : `Benutzer: ${info.benutzer} - Passwort: ${info.passwort}`;
    const pflicht = document.createElement('div');
    pflicht.textContent = 'Das Passwort muss direkt nach der Anmeldung geaendert werden.';
    box.append(titel, zeile, pflicht);
    box.classList.remove('hidden');
    if (!username.value) username.value = info.benutzer;
  })
  .catch(() => {});

form.addEventListener('submit', async (event) => {
  if (form.onsubmit) return;
  event.preventDefault();
  clearError();

  const name = username.value.trim();
  const secret = password.value;
  if (!name || !secret) {
    showError('Benutzername und Passwort sind erforderlich.');
    return;
  }

  button.disabled = true;
  button.textContent = 'Anmelden ...';
  try {
    const res = await api.login(name, secret);
    if (res.needs2fa) {
      await zweiterSchritt(res.ticket);
      return;
    }
    // Ein erzwungener Passwortwechsel wird im Dashboard abgefragt.
    window.location.replace('/');
  } catch (err) {
    showError(err.message);
    password.value = '';
    password.focus();
  } finally {
    button.disabled = false;
    button.textContent = 'Anmelden';
  }
});

/** Zweiter Schritt: Code aus der Authenticator-App (oder Wiederherstellungscode). */
function zweiterSchritt(ticket) {
  form.replaceChildren();
  const titel = document.createElement('h2');
  titel.textContent = 'Zweiter Faktor';
  const feld = document.createElement('div');
  feld.className = 'field';
  const label = document.createElement('label');
  label.htmlFor = 'code2fa';
  label.textContent = 'Code aus der Authenticator-App (oder Wiederherstellungscode)';
  const eingabe = document.createElement('input');
  eingabe.type = 'text';
  eingabe.id = 'code2fa';
  eingabe.autocomplete = 'one-time-code';
  eingabe.inputMode = 'numeric';
  eingabe.required = true;
  feld.append(label, eingabe);
  const knopf = document.createElement('button');
  knopf.className = 'btn btn-primary';
  knopf.type = 'submit';
  knopf.style.width = '100%';
  knopf.textContent = 'Anmelden';
  form.append(titel, errorBox, feld, knopf);
  clearError();
  eingabe.focus();
  return new Promise(() => {
    form.onsubmit = async (event) => {
      event.preventDefault();
      clearError();
      knopf.disabled = true;
      try {
        await api.login2fa(ticket, eingabe.value.trim());
        window.location.replace('/');
      } catch (err) {
        showError(err.message);
        eingabe.value = '';
        eingabe.focus();
      } finally {
        knopf.disabled = false;
      }
    };
  });
}
