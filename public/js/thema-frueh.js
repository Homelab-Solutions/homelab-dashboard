/* Laedt vor dem ersten Zeichnen das zuletzt gewaehlte Design (kein Aufblitzen).
   Klassisches Skript (kein Modul), damit es synchron im <head> laufen kann. */
(function () {
  var erlaubt = ['auto', 'dark', 'light', 'graphit', 'papier'];
  var wahl = 'auto';
  try {
    var gespeichert = localStorage.getItem('hd-thema');
    if (erlaubt.indexOf(gespeichert) >= 0) wahl = gespeichert;
  } catch (e) { /* Speicher gesperrt */ }
  if (wahl === 'auto') {
    wahl = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  document.documentElement.setAttribute('data-theme', wahl);
})();
