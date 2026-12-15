/* Reine Layout-Funktionen fuer die freie Anordnung (keine DOM-Zugriffe,
   Unit-testbar). Die gespeicherten Positionen (Prozentwerte) sind die alleinige
   Wahrheit und werden nie durch diese Datei veraendert: entweder passt das
   gespeicherte Layout komplett kollisionsfrei in den Container (dann wird es
   exakt so angezeigt), oder es wird fuer ALLE Kacheln auf das Raster
   umgeschaltet (siehe fitsFreeLayout). Eine Teilverschiebung einzelner
   Kacheln gibt es nicht mehr. */

export const FREE_LAYOUT_MIN_WIDTH = 1000;
export const TILE_GAP = 8;

/** Prueft, ob zwei Rechtecke (inkl. Mindestabstand) sich ueberschneiden. Wird
 *  sowohl von fitsFreeLayout als auch waehrend des Ziehens (home.js) gegen die
 *  gespeicherten bzw. aktuell angezeigten Positionen genutzt. */
export function rectsOverlap(a, b, gap = TILE_GAP) {
  return !(
    a.x + a.width + gap <= b.x ||
    b.x + b.width + gap <= a.x ||
    a.y + a.height + gap <= b.y ||
    b.y + b.height + gap <= a.y
  );
}

/**
 * Prueft rein geometrisch (keine Mutation der Eingaben), ob das gespeicherte
 * Freiform-Layout bei der aktuellen Containergroesse vollstaendig kollisionsfrei
 * und innerhalb der Grenzen darstellbar ist: keine zwei Kacheln ueberlappen
 * (inkl. Mindestabstand `minGap`) UND jede Kachel liegt vollstaendig innerhalb
 * von [0, containerWidth] x [0, containerHeight].
 *
 * @param {Array<{id: string|number, x: number, y: number}>} tiles Positionen in Pixeln.
 * @param {number} containerWidth Breite des Containers in Pixeln.
 * @param {number} containerHeight Verfuegbare Hoehe des Containers in Pixeln.
 * @param {Record<string|number, {width:number, height:number}>} tileSizes Gemessene Kachelmasse je id.
 * @param {number} [minGap] Mindestabstand zwischen Kacheln (Standard TILE_GAP).
 * @returns {boolean}
 */
export function fitsFreeLayout(tiles, containerWidth, containerHeight, tileSizes, minGap = TILE_GAP) {
  const width = Math.max(0, containerWidth);
  const height = Math.max(0, containerHeight);

  const rects = tiles.map((tile) => {
    const size = tileSizes[tile.id] || { width: 0, height: 0 };
    return {
      id: tile.id,
      x: tile.x,
      y: tile.y,
      width: Math.max(0, size.width),
      height: Math.max(0, size.height),
    };
  });

  for (const rect of rects) {
    if (rect.x < 0 || rect.y < 0) return false;
    if (rect.x + rect.width > width) return false;
    if (rect.y + rect.height > height) return false;
  }

  for (let i = 0; i < rects.length; i += 1) {
    for (let j = i + 1; j < rects.length; j += 1) {
      if (rectsOverlap(rects[i], rects[j], minGap)) return false;
    }
  }

  return true;
}

/**
 * Ordnet die Kacheln fuer die Anzeige kollisionsfrei an, ohne auf das Raster
 * auszuweichen: Kacheln in ihrer gespeicherten Position bleiben dort, solange
 * sie seitlich passen und keine schon platzierte Kachel ueberlappen. Alle
 * anderen bekommen den ersten freien Platz (von oben links). Nach unten darf
 * die Anordnung ueber die Containerhoehe hinauswachsen (`height` im Ergebnis).
 * Gespeichert wird nichts; `moved` nennt die nur zur Anzeige verschobenen Ids.
 *
 * @returns {{positions: Record<string|number,{x:number,y:number}>, height:number, moved:Array}}
 */
export function resolveFreeLayout(tiles, containerWidth, containerHeight, tileSizes, gap = TILE_GAP) {
  const width = Math.max(0, containerWidth);
  const placed = [];
  const positions = {};
  const moved = [];
  const sizeOf = (id) => {
    const s = tileSizes[id] || { width: 0, height: 0 };
    return { width: Math.max(0, s.width), height: Math.max(0, s.height) };
  };
  const free = (rect) =>
    rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= width &&
    !placed.some((other) => rectsOverlap(rect, other, gap));

  const rest = [];
  for (const tile of tiles) {
    const rect = { x: tile.x, y: tile.y, ...sizeOf(tile.id) };
    if (free(rect)) {
      placed.push(rect);
      positions[tile.id] = { x: rect.x, y: rect.y };
    } else {
      rest.push(tile);
    }
  }

  for (const tile of rest) {
    const size = sizeOf(tile.id);
    const candidates = [{ x: 0, y: 0 }];
    for (const r of placed) {
      candidates.push({ x: r.x + r.width + gap, y: r.y }, { x: 0, y: r.y + r.height + gap }, { x: r.x, y: r.y + r.height + gap });
    }
    candidates.sort((a, b) => a.y - b.y || a.x - b.x);
    let spot = candidates.find((c) => free({ ...c, ...size }));
    if (!spot) {
      const bottom = placed.reduce((m, r) => Math.max(m, r.y + r.height + gap), 0);
      spot = { x: 0, y: bottom };
    }
    placed.push({ ...spot, ...size });
    positions[tile.id] = spot;
    moved.push(tile.id);
  }

  const bottom = placed.reduce((m, r) => Math.max(m, r.y + r.height), 0);
  return { positions, height: Math.max(containerHeight, bottom + (placed.length ? gap : 0)), moved };
}
