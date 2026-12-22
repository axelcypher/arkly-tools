/**
 * Pfade und Dateinamen, gemeinsam für alle Apps. Reine Textarbeit, ohne Zugriff auf die Platte: Pfade kommen von
 * Windows („C:\\…“, „\\\\server\\…“), macOS und Linux („/…“), relative Pfade im Projektordner sind immer mit „/“ getrennt.
 *
 * Bestehende Namensmuster nicht umstellen, wo eine App ihre Dateien am Namen wiederfindet (Rechnungen in FABRIO,
 * Unterlagen in PERMIO) – sonst werden vorhandene Dateien nicht mehr erkannt.
 */

/** Ist das ein vollständiger Pfad (Windows oder Unix) und nicht nur ein Dateiname? */
export function istPfad(s: string): boolean {
  return /^([a-zA-Z]:[\\/]|\\\\|\/)/.test(s);
}

/** Dateiname ohne Ordner */
export function dateiname(pfad: string): string {
  return pfad.split(/[\\/]/).pop() || pfad;
}

/** Ordner eines vollständigen Pfads (null bei bloßem Dateinamen); die Wurzel behält ihren Trenner („C:\\“, „/“) */
export function ordnerVon(pfad: string | null | undefined): string | null {
  if (!pfad || !istPfad(pfad)) return null;
  const i = Math.max(pfad.lastIndexOf('/'), pfad.lastIndexOf('\\'));
  // „C:“ ohne Trenner wäre der aktuelle Ordner des Laufwerks, nicht seine Wurzel
  if (i === 0 || (i === 2 && pfad[1] === ':')) return pfad.slice(0, i + 1);
  return pfad.slice(0, i);
}

/** Ordner eines relativen Pfads im Projektordner („/“ getrennt); leer, wenn die Datei direkt darin liegt */
export function ordnerRelativ(pfad: string): string {
  const i = pfad.lastIndexOf('/');
  return i > 0 ? pfad.slice(0, i) : '';
}

/** Dateiname ohne Endung */
export function ohneEndung(name: string): string {
  return name.replace(/\.[^.\\/]+$/, '');
}

/** Endung in Kleinbuchstaben ohne Punkt („Plan.PDF“ → „pdf“); leer, wenn es keine gibt */
export function endung(name: string): string {
  return /[^\\/]\.([^.\\/]+)$/.exec(name)?.[1].toLowerCase() ?? '';
}

/** Pfad aus Ordner und relativem Teil – mit dem Trenner, den der Ordner schon verwendet */
export function verbinde(root: string, rel: string): string {
  const sep = root.includes('\\') ? '\\' : '/';
  const teile = rel.split(/[\\/]+/).filter(Boolean);
  return [root.replace(/[\\/]+$/, ''), ...teile].join(sep);
}

/**
 * Relativer Pfad von `datei` unter `ordner`, mit „/“ getrennt; null, wenn sie nicht darin liegt. Groß-/Kleinschreibung
 * und die Art des Trenners zählen nicht (Windows); „C:\\Haus 2\\x“ liegt nicht in „C:\\Haus“.
 */
export function relativ(ordner: string, datei: string): string | null {
  const o = ordner.replace(/\\/g, '/').replace(/\/+$/, '');
  const d = datei.replace(/\\/g, '/');
  return d.toLowerCase().startsWith(`${o.toLowerCase()}/`) ? d.slice(o.length).replace(/^\/+/, '') : null;
}

/**
 * Text als Datei- oder Ordnername: in Windows verbotene Zeichen und Steuerzeichen durch `ersatz`; `leer`, wenn nichts
 * übrig bleibt. Mit `streng` entfallen auch Punkte und Leerzeichen am Ende (Windows schneidet sie sonst selbst ab,
 * die Datei hieße anders als erwartet) und reservierte Namen („CON“, „LPT1“) bekommen einen Unterstrich.
 */
export function sichererName(text: string, o: { ersatz?: string; leer?: string; streng?: boolean } = {}): string {
  const { ersatz = '_', leer = 'Datei' } = o;
  // eslint-disable-next-line no-control-regex
  let s = text.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, () => ersatz).trim();
  if (o.streng) {
    s = s.replace(/[. ]+$/, '');
    if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s)) s = `_${s}`;
  }
  return s || leer;
}
