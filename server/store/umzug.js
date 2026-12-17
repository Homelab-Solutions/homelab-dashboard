'use strict';

/**
 * Kopiert den kompletten Datenbestand von einem Store in einen anderen und
 * prueft danach die Anzahl der Datensaetze. Die Quelle bleibt unveraendert
 * (bei Datei-Storage bleibt dashboard.json als Sicherung erhalten).
 */
async function umziehen(quelle, ziel) {
  const dump = await quelle.exportAll();
  const erwartet = {
    users: dump.users.length,
    bookmarks: dump.bookmarks.length,
    settings: dump.settings.length,
  };

  await ziel.replaceAll(dump);

  const pruef = await ziel.exportAll();
  const erhalten = {
    users: pruef.users.length,
    bookmarks: pruef.bookmarks.length,
    settings: pruef.settings.length,
  };
  for (const key of Object.keys(erwartet)) {
    if (erwartet[key] !== erhalten[key]) {
      throw new Error(
        `Pruefung fehlgeschlagen: ${key} ${erwartet[key]} erwartet, ${erhalten[key]} im Ziel`
      );
    }
  }
  return erwartet;
}

module.exports = { umziehen };
