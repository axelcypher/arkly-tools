/**
 * Text für XML 1.0: Steuerzeichen, die dort auch als Entität nicht vorkommen dürfen (z. B. U+0002 oder der senkrechte
 * Tabulator aus Word), würden die ganze Datei für andere Programme unlesbar machen. Der senkrechte Tabulator und der
 * Seitenvorschub trennen Text und werden zum Leerzeichen, die übrigen fallen weg.
 */
export const xmlSauber = (s: string): string =>
  // eslint-disable-next-line no-control-regex
  s.replace(/[\u000B\u000C]/g, ' ').replace(/[\u0000-\u0008\u000E-\u001F\uFFFE\uFFFF]/g, '');
