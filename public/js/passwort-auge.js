/* Auge-Symbol in jedem Passwortfeld: Klick zeigt das Passwort, erneuter Klick verbirgt es.
   Wirkt auch auf spaeter eingefuegte Felder (Dialoge, Einstellungen). */

const AUGE =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z"/><circle cx="12" cy="12" r="3"/></svg>';
const AUGE_ZU =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="m1 1 22 22"/></svg>';

function ausstatten(input) {
  if (input.dataset.auge) return;
  input.dataset.auge = '1';
  const huelle = document.createElement('span');
  huelle.className = 'pw-huelle';
  input.parentNode.insertBefore(huelle, input);
  huelle.appendChild(input);
  const knopf = document.createElement('button');
  knopf.type = 'button';
  knopf.className = 'pw-auge';
  knopf.setAttribute('aria-label', 'Passwort anzeigen');
  knopf.setAttribute('aria-pressed', 'false');
  knopf.innerHTML = AUGE;
  knopf.addEventListener('click', () => {
    const zeigen = input.type === 'password';
    input.type = zeigen ? 'text' : 'password';
    knopf.innerHTML = zeigen ? AUGE_ZU : AUGE;
    knopf.setAttribute('aria-label', zeigen ? 'Passwort verbergen' : 'Passwort anzeigen');
    knopf.setAttribute('aria-pressed', String(zeigen));
    input.focus();
  });
  huelle.appendChild(knopf);
}

function durchsuchen(wurzel) {
  if (wurzel.matches && wurzel.matches('input[type="password"]')) ausstatten(wurzel);
  if (wurzel.querySelectorAll) wurzel.querySelectorAll('input[type="password"]').forEach(ausstatten);
}

export function passwortAugen() {
  durchsuchen(document.body);
  new MutationObserver((liste) => {
    for (const m of liste) m.addedNodes.forEach((n) => n.nodeType === 1 && durchsuchen(n));
  }).observe(document.body, { childList: true, subtree: true });
}
